use argon2::{Argon2, password_hash::{PasswordHasher, PasswordVerifier}};
use chrono::{DateTime, Utc};
use poem::{
    Result, handler,
    http::StatusCode,
    web::{Data, Json},
};
use serde_json::{json, Value};
use sqlx::{PgPool};

use crate::utils::db_creation::{StopStatus, RideType};



// Log l'erreur côté serveur, renvoie une 500 sans détails au client
pub fn internal_err(e: impl std::fmt::Display) -> poem::Error {
    eprintln!("SERVER ERROR: {e}");
    StatusCode::INTERNAL_SERVER_ERROR.into()
}

pub fn hash(passwd: &str) -> Result<String> {
    Ok(Argon2::default().hash_password(passwd.as_bytes()).map_err(internal_err)?.to_string())
}

const DEFAULT_RADIUS: f64 = 1000.0; // 1km radius search for nearby users TODO: change it


#[handler]
pub async fn ping(Data(pool): Data<&PgPool>) -> Result<Json<Value>> {

    let (version,): (String,) = sqlx::query_as("SELECT version()")
        .fetch_one(pool)
        .await
        .map_err(internal_err)?;

    Ok(Json(json!({ "result": version })))
}


#[handler]
pub async fn create_user(Data(pool): Data<&PgPool>, Json(user): Json<Value>) -> Result<Json<Value>> {

    let tel = user["tel"].as_str().ok_or_else(|| poem::Error::from_string("ERROR: Missing tel", StatusCode::BAD_REQUEST))?;
    let name = user["name"].as_str().ok_or_else(|| poem::Error::from_string("ERROR: Missing name", StatusCode::BAD_REQUEST))?;
    let passwd = user["passwd"].as_str().ok_or_else(|| poem::Error::from_string("ERROR: Missing passwd", StatusCode::BAD_REQUEST))?;

    // Le tel sert d'identifiant pour /auth : il doit être unique
    let existing: Option<(i32,)> = sqlx::query_as(
        "SELECT user_id FROM users WHERE user_tel = $1"
    )
    .bind(tel)
    .fetch_optional(pool)
    .await
    .map_err(internal_err)?;

    if existing.is_some() {
        return Err(poem::Error::from_string("ERROR: user already created", StatusCode::CONFLICT));
    }

    let (id,): (i32,) = sqlx::query_as(
        "INSERT INTO users (user_name, user_tel, user_passwd)
         VALUES ($1, $2, $3)
         RETURNING user_id"
    )
    .bind(name)
    .bind(tel)
    .bind(hash(passwd)?)
    .fetch_one(pool)
    .await
    .map_err(internal_err)?;

    create_session(pool, id).await
}


#[handler]
pub async fn get_possible_ride(Data(pool): Data<&PgPool>, Json(json): Json<Value>) -> Result<Json<Value>> {

    let user_id = get_user_id_from_token(pool, json["token"].as_str().ok_or_else(|| poem::Error::from_string("ERROR: Missing token", StatusCode::BAD_REQUEST))?).await?;

    if json.get("lat_end").is_none() && json.get("lng_end").is_none() {
        let rides: Vec<(i32, String, f64, f64, f64, f64)> = sqlx::query_as(
            "SELECT ride.ride_id, users.user_name, ride.lat_start, ride.lng_start, ride.lat_end, ride.lng_end
             FROM ride
             JOIN users ON users.user_id = ride.user_id
             ORDER BY ride.ride_id"
        )
        .fetch_all(pool)
        .await
        .map_err(internal_err)?;

        let result: Vec<Value> = rides.into_iter()
            .map(|(ride_id, user_name, lat_start, lng_start, lat_end, lng_end)| {
                json!({ "ride_id": ride_id, "user_name": user_name, "lat_start": lat_start, "lng_start": lng_start, "lat_end": lat_end, "lng_end": lng_end })
            })
            .collect();

        return Ok(Json(json!({ "rides": result })));
    }

    // get start loc from json if present, else get it from users location
    let (lat_start, lng_start) = if json.get("lat_start").is_some() && json.get("lng_start").is_some() {
        (
            json["lat_start"].as_f64().ok_or_else(|| poem::Error::from_string("ERROR: Invalid lat_start", StatusCode::BAD_REQUEST))?,
            json["lng_start"].as_f64().ok_or_else(|| poem::Error::from_string("ERROR: Invalid lng_start", StatusCode::BAD_REQUEST))?,
        )
    } else {
        let (lat, lng): (Option<f64>, Option<f64>) = sqlx::query_as(
            "SELECT lat, lng FROM users WHERE user_id = $1"
        )
        .bind(user_id)
        .fetch_one(pool)
        .await
        .map_err(internal_err)?;

        lat.zip(lng).ok_or_else(|| poem::Error::from_string(
            "ERROR: No start position given and user location not set",
            StatusCode::BAD_REQUEST,
        ))?
    };

    let radius = json["radius"].as_f64().unwrap_or(DEFAULT_RADIUS);
    let lat_end = json["lat_end"].as_f64().ok_or_else(|| poem::Error::from_string("ERROR: Missing lat_end", StatusCode::BAD_REQUEST))?;
    let lng_end = json["lng_end"].as_f64().ok_or_else(|| poem::Error::from_string("ERROR: Missing lng_end", StatusCode::BAD_REQUEST))?;

    let mut arrival_time_str;
    if json.get("arrival_time").is_none() {
        arrival_time_str = "";
    }
    else {
        arrival_time_str = json["arrival_time"].as_str().ok_or_else(|| poem::Error::from_string("ERROR: Missing arrival_time", StatusCode::BAD_REQUEST))?; 
    }

    get_ride_near(Data(pool), lat_start, lng_start, radius, lat_end, lng_end, arrival_time_str).await
}


#[handler]
pub async fn auth(Data(pool): Data<&PgPool>, Json(auth_json): Json<Value>) -> Result<Json<Value>> {

    let tel = auth_json["tel"].as_str().ok_or_else(|| poem::Error::from_string("ERROR: Missing tel", StatusCode::BAD_REQUEST))?;
    let passwd = auth_json["passwd"].as_str().ok_or_else(|| poem::Error::from_string("ERROR: Missing passwd", StatusCode::BAD_REQUEST))?;

    // Le hash argon2 contient un sel aléatoire : on récupère le hash stocké et on le vérifie (re-hasher ne donne jamais le même résultat)
    let row: Option<(i32, String)> = sqlx::query_as(
        "SELECT user_id, user_passwd FROM users WHERE user_tel = $1"
    )
    .bind(tel)
    .fetch_optional(pool)
    .await
    .map_err(internal_err)?;

    let (id, passwd_hash) = row.ok_or_else(|| poem::Error::from_status(StatusCode::UNAUTHORIZED))?;

    Argon2::default()
        .verify_password(passwd.as_bytes(), passwd_hash.as_str())
        .map_err(|_| poem::Error::from_status(StatusCode::UNAUTHORIZED))?;

    // Seul le hash du token est stocké en base : impossible de renvoyer l'ancien, on en crée un nouveau
    create_session(pool, id).await
}


#[handler]
pub async fn create_ride(Data(pool): Data<&PgPool>, Json(json): Json<Value>) -> Result<Json<Value>> {

    let token = json["token"].as_str().ok_or_else(|| poem::Error::from_string("ERROR: Missing token", StatusCode::BAD_REQUEST))?;
    let ride_start_str = json["ride_start"].as_str().ok_or_else(|| poem::Error::from_string("ERROR: Missing ride_start", StatusCode::BAD_REQUEST))?;
    let ride_goal_time_str = json["ride_goal_time"].as_str().ok_or_else(|| poem::Error::from_string("ERROR: Missing ride_goal_time", StatusCode::BAD_REQUEST))?;
    let lat_start = json["lat_start"].as_f64().ok_or_else(|| poem::Error::from_string("ERROR: Missing lat_start", StatusCode::BAD_REQUEST))?;
    let lng_start = json["lng_start"].as_f64().ok_or_else(|| poem::Error::from_string("ERROR: Missing lng_start", StatusCode::BAD_REQUEST))?;
    let lat_end = json["lat_end"].as_f64().ok_or_else(|| poem::Error::from_string("ERROR: Missing lat_end", StatusCode::BAD_REQUEST))?;
    let lng_end = json["lng_end"].as_f64().ok_or_else(|| poem::Error::from_string("ERROR: Missing lng_end", StatusCode::BAD_REQUEST))?;
    let ride_type = json["type"].as_i64().ok_or_else(|| poem::Error::from_string("ERROR: Missing type", StatusCode::BAD_REQUEST))?;

    let n_seats = json["n_seats"].as_i64().ok_or_else(|| poem::Error::from_string("ERROR: Missing n_seats", StatusCode::BAD_REQUEST))?;

    if ride_type < 0 || ride_type > 3 {
        return Err(poem::Error::from_string("ERROR: Invalid ride type", StatusCode::BAD_REQUEST));
    }

    if n_seats < 1 || n_seats > i32::MAX as i64 {
        return Err(poem::Error::from_string("ERROR: Invalid n_seats", StatusCode::BAD_REQUEST));
    }

    let id_user = get_user_id_from_token(pool, token)
        .await
        .map_err(|_| poem::Error::from_string("ERROR: Cannot find user from token", StatusCode::UNAUTHORIZED))?;

    let ride_start: DateTime<Utc> = ride_start_str.parse()
        .map_err(|_| poem::Error::from_string("ERROR: Invalid format for ride_start", StatusCode::BAD_REQUEST))?;
    let ride_goal_time: DateTime<Utc> = ride_goal_time_str.parse()
        .map_err(|_| poem::Error::from_string("ERROR: Invalid format for ride_goal_time", StatusCode::BAD_REQUEST))?;

    let (ride_id,): (i32,) = sqlx::query_as(
        "INSERT INTO ride (user_id, ride_start, ride_goal_time, lat_start, lng_start, lat_end, lng_end, type, n_seats)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING ride_id"
    )
    .bind(id_user)
    .bind(ride_start)
    .bind(ride_goal_time)
    .bind(lat_start)
    .bind(lng_start)
    .bind(lat_end)
    .bind(lng_end)
    .bind(ride_type as i32)
    .bind(n_seats as i32)
    .fetch_one(pool)
    .await
    .map_err(internal_err)?;

    Ok(Json(json!({ "ride_id": ride_id })))

}


#[handler]
pub async fn delete_user(Data(pool): Data<&PgPool>, Json(json): Json<Value>) -> Result<Json<Value>> {

    let token = json["token"].as_str().ok_or_else(|| poem::Error::from_string("ERROR: Missing token", StatusCode::BAD_REQUEST))?;

    let id_user = get_user_id_from_token(pool, token)
        .await
        .map_err(|_| poem::Error::from_string("ERROR: Cannot find user from token", StatusCode::UNAUTHORIZED))?;

    sqlx::query(
        "DELETE FROM users WHERE user_id = $1"
    )
    .bind(id_user)
    .execute(pool)
    .await
    .map_err(internal_err)?;

    Ok(Json(json!({ "result": "deleted" })))
}


#[handler]
pub async fn get_my_infos(Data(pool): Data<&PgPool>, Json(json): Json<Value>) -> Result<Json<Value>> {

    let token = json["token"].as_str().ok_or_else(|| poem::Error::from_string("ERROR: Missing token", StatusCode::BAD_REQUEST))?;

    let id_user = get_user_id_from_token(pool, token)
        .await
        .map_err(|_| poem::Error::from_string("ERROR: Cannot find user from token", StatusCode::UNAUTHORIZED))?;

    return get_user_infos(pool, id_user).await;
}


#[handler]
pub async fn create_stop(Data(pool): Data<&PgPool>, Json(json): Json<Value>) -> Result<Json<Value>> {

    let token = json["token"].as_str().ok_or_else(|| poem::Error::from_string("ERROR: Missing token", StatusCode::BAD_REQUEST))?;
    let ride_id = json["ride_id"].as_i64().ok_or_else(|| poem::Error::from_string("ERROR: Missing ride_id", StatusCode::BAD_REQUEST))?;
    let stop_lat = json["stop_lat"].as_f64().ok_or_else(|| poem::Error::from_string("ERROR: Missing stop_lat", StatusCode::BAD_REQUEST))?;
    let stop_lng = json["stop_lng"].as_f64().ok_or_else(|| poem::Error::from_string("ERROR: Missing stop_lng", StatusCode::BAD_REQUEST))?;
    let stop_order = json["stop_order"].as_i64().ok_or_else(|| poem::Error::from_string("ERROR: Missing stop_order", StatusCode::BAD_REQUEST))?;

    let id_user = get_user_id_from_token(pool, token)
        .await
        .map_err(|_| poem::Error::from_string("ERROR: Cannot find user from token", StatusCode::UNAUTHORIZED))?;

    let (ride_type,): (i32,) = sqlx::query_as(
        "SELECT type FROM ride WHERE ride_id = $1"
    )
    .bind(ride_id as i32)
    .fetch_one(pool)
    .await
    .map_err(internal_err)?;

    if ride_type != RideType::Car as i32 {
        return Err(poem::Error::from_string("ERROR: Stops can only be created for car rides", StatusCode::BAD_REQUEST));
    }

    // Insert the new stop and shift the existing stops if necessary
    // It allow not to do many requests
    let stop_id: Option<(i32,)> = sqlx::query_as(
        "WITH bounds AS (
            SELECT COALESCE(MAX(stop_order), 0) + 1 AS next_order
            FROM ride_stop
            WHERE ride_id = $1
        ),
        shift AS (
            UPDATE ride_stop
                SET stop_order = stop_order + 1
            WHERE ride_id = $1
                AND stop_order >= $5::int
                AND $5::int BETWEEN 1 AND (SELECT next_order FROM bounds)
        )
        INSERT INTO ride_stop (ride_id, user_id, stop_lat, stop_lng, stop_order, status)
        SELECT $1, $2, $3, $4, $5::int, $6
        FROM bounds
        WHERE $5::int BETWEEN 1 AND next_order
        RETURNING stop_id"
    )
    .bind(ride_id as i32)
    .bind(id_user)
    .bind(stop_lat)
    .bind(stop_lng)
    .bind(stop_order as i32)
    .bind(StopStatus::OnDemand as i32)
    .fetch_optional(pool)
    .await
    .map_err(internal_err)?;

    let (stop_id,) = stop_id.ok_or_else(|| {
        poem::Error::from_string(
            "ERROR: stop_order must be 1 or directly follow the existing stops",
            StatusCode::BAD_REQUEST,
        )
    })?;

    Ok(Json(json!({ "stop_id": stop_id })))
}


#[handler]
pub async fn get_ride_infos(Data(pool): Data<&PgPool>, Json(json): Json<Value>) -> Result<Json<Value>> {

    let token = json["token"].as_str().ok_or_else(|| poem::Error::from_string("ERROR: Missing token", StatusCode::BAD_REQUEST))?;
    let ride_id = json["ride_id"].as_i64().ok_or_else(|| poem::Error::from_string("ERROR: Missing ride_id", StatusCode::BAD_REQUEST))?;

    get_user_id_from_token(pool, token)
        .await
        .map_err(|_| poem::Error::from_string("ERROR: Cannot find user from token", StatusCode::UNAUTHORIZED))?;

    let row: Option<(i32, DateTime<Utc>, DateTime<Utc>, f64, f64, f64, f64, i32, String)> = sqlx::query_as(
        "SELECT ride.user_id, ride_start, ride_goal_time, lat_start, lng_start, lat_end, lng_end, type, users.user_tel
         FROM ride
         JOIN users ON users.user_id = ride.user_id
         WHERE ride_id = $1"
    )
    .bind(ride_id as i32)
    .fetch_optional(pool)
    .await
    .map_err(internal_err)?;

    let (user_id, ride_start, ride_goal_time, lat_start, lng_start, lat_end, lng_end, ride_type, user_tel) = row.ok_or_else(|| poem::Error::from_string("ERROR: Cannot find ride from id", StatusCode::NOT_FOUND))?;

    let stops: Vec<(i32, i32, f64, f64, i32, i32)> = sqlx::query_as(
        "SELECT stop_id, user_id, stop_lat, stop_lng, stop_order, status
         FROM ride_stop
         WHERE ride_id = $1
         ORDER BY stop_order"
    )
    .bind(ride_id as i32)
    .fetch_all(pool)
    .await
    .map_err(internal_err)?;

    let stops_json: Vec<Value> = stops
        .into_iter()
        .map(|(stop_id, stop_user_id, stop_lat, stop_lng, stop_order, status)| json!({
            "stop_id": stop_id,
            "user_id": stop_user_id,
            "stop_lat": stop_lat,
            "stop_lng": stop_lng,
            "stop_order": stop_order,
            "status": status
        }))
        .collect();

    Ok(Json(json!({
        "user_id": user_id,
        "user_tel": user_tel,
        "ride_start": ride_start.to_rfc3339(),
        "ride_goal_time": ride_goal_time.to_rfc3339(),
        "lat_start": lat_start,
        "lng_start": lng_start,
        "lat_end": lat_end,
        "lng_end": lng_end,
        "type": ride_type,
        "stops": stops_json
    })))
}


#[handler]
pub async fn delete_ride(Data(pool): Data<&PgPool>, Json(json): Json<Value>) -> Result<Json<Value>> {

    let token = json["token"].as_str().ok_or_else(|| poem::Error::from_string("ERROR: Missing token", StatusCode::BAD_REQUEST))?;
    let ride_id = json["ride_id"].as_i64().ok_or_else(|| poem::Error::from_string("ERROR: Missing ride_id", StatusCode::BAD_REQUEST))?;

    let id_user = get_user_id_from_token(pool, token)
        .await
        .map_err(|_| poem::Error::from_string("ERROR: Cannot find user from token", StatusCode::UNAUTHORIZED))?;

    let row: Option<(i32,)> = sqlx::query_as(
        "SELECT user_id FROM ride WHERE ride_id = $1"
    )
    .bind(ride_id as i32)
    .fetch_optional(pool)
    .await
    .map_err(internal_err)?;

    let (ride_user_id,) = row.ok_or_else(|| poem::Error::from_string("ERROR: Cannot find ride from id", StatusCode::NOT_FOUND))?;

    if ride_user_id != id_user {
        return Err(poem::Error::from_string("ERROR: User is not the owner of the ride", StatusCode::FORBIDDEN));
    }

    sqlx::query(
        "DELETE FROM ride WHERE ride_id = $1"
    )
    .bind(ride_id as i32)
    .execute(pool)
    .await
    .map_err(internal_err)?;

    Ok(Json(json!({ "result": "deleted" })))
}


#[handler]
pub async fn set_my_infos(Data(pool): Data<&PgPool>, Json(json): Json<Value>) -> Result<Json<Value>> {
    let token = json["token"].as_str()
        .ok_or_else(|| poem::Error::from_string("ERROR: Missing token", StatusCode::BAD_REQUEST))?;

    let id_user = get_user_id_from_token(pool, token).await
        .map_err(|_| poem::Error::from_string("ERROR: Cannot find user from token", StatusCode::UNAUTHORIZED))?;

    sqlx::query(
        "UPDATE users SET
            user_name = COALESCE($1, user_name),
            user_tel  = COALESCE($2, user_tel),
            lat = COALESCE($3, lat),
            lng = COALESCE($4, lng),
            user_ics = COALESCE($5, user_ics)
         WHERE user_id = $6"
    )
    .bind(json["user_name"].as_str())
    .bind(json["user_tel"].as_str())
    .bind(json["lat"].as_f64())
    .bind(json["lng"].as_f64())
    .bind(json["user_ics"].as_str())
    .bind(id_user)
    .execute(pool)
    .await
    .map_err(internal_err)?;

    Ok(Json(json!({ "result": "updated" })))
}


async fn get_user_infos(pool: &PgPool, user_id: i32) -> Result<Json<Value>> {
    let row: Option<(String, String, Option<f64>, Option<f64>, Option<String>)> = sqlx::query_as(
        "SELECT user_name, user_tel, lat, lng, user_ics FROM users WHERE user_id = $1"
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await
    .map_err(internal_err)?;

    let (user_name, user_tel, lat, lng, user_ics) = row.ok_or_else(|| poem::Error::from_string("ERROR: Cannot find user from id", StatusCode::NOT_FOUND))?;

    Ok(Json(json!({ "user_name": user_name, "user_tel": user_tel, "lat": lat, "lng": lng, "user_ics": user_ics })))
}


async fn get_user_id_from_token(pool: &PgPool, token: &str) -> Result<i32> {
    let row: Option<(i32,)> = sqlx::query_as(
        "SELECT user_id FROM sessions WHERE token_hash = sha256($1) AND expires_at > now()"
    )
    .bind(token.as_bytes())
    .fetch_optional(pool)
    .await
    .map_err(internal_err)?;

    row.map(|(id,)| id)
        .ok_or_else(|| poem::Error::from_status(StatusCode::UNAUTHORIZED))
}


async fn create_session(pool: &PgPool, user_id: i32) -> Result<Json<Value>> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(internal_err)?;
    let token = hex::encode(bytes);

    // Une seule session active par user : on supprime les anciennes (expirées ou non)
    sqlx::query("DELETE FROM sessions WHERE user_id = $1")
        .bind(user_id)
        .execute(pool)
        .await
        .map_err(internal_err)?;

    let (expires_at,): (DateTime<Utc>,) = sqlx::query_as(
        "INSERT INTO sessions (token_hash, user_id)
         VALUES (sha256($1), $2)
         RETURNING expires_at"
    )
    .bind(token.as_bytes())
    .bind(user_id)
    .fetch_one(pool)
    .await
    .map_err(internal_err)?;

    Ok(Json(json!({ "token": token, "expires_at": expires_at })))
}


async fn get_ride_near(Data(pool): Data<&PgPool>, lat_start: f64, lng_start: f64, radius: f64, lat_end: f64, lng_end: f64, arrival_time_str: &str) -> Result<Json<Value>> {
    /* For now it just applyes circular search on start and end positions */
    let arrival_time: Option<DateTime<Utc>> = if arrival_time_str.trim().is_empty() {
        None
    } else {
        Some(arrival_time_str.parse().map_err(|_| {
            poem::Error::from_string("ERROR: Invalid format for arrival_time", StatusCode::BAD_REQUEST)
        })?)
    };

    let rides: Vec<(f64, f64, i32, f64, f64, i32)> = sqlx::query_as::<_, (f64, f64, i32, f64, f64, i32)>(
    "SELECT lat_start, lng_start, ride_id, lat_end, lng_end, n_seats
        FROM ride
        WHERE ($6::timestamptz IS NULL OR ride_goal_time <= $6)
        AND earth_distance(ll_to_earth(lat_start, lng_start), ll_to_earth($1, $2)) < $3
        AND earth_distance(ll_to_earth(lat_end, lng_end), ll_to_earth($4, $5)) < $3")
    .bind(lat_start)
    .bind(lng_start)
    .bind(radius)
    .bind(lat_end)
    .bind(lng_end)
    .bind(arrival_time)
    .fetch_all(pool)
    .await
    .map_err(internal_err)?;

    let mut found_rides = Vec::new();
    for (lat_start, lng_start, ride_id, lat_end, lng_end, n_seats) in rides {
        let remaining_seats = get_n_remaining_seats(pool, ride_id, n_seats).await?;
        if remaining_seats > 0 {
            found_rides.push(json!({ "lat_start": lat_start, "lng_start": lng_start, "ride_id": ride_id, "lat_end": lat_end, "lng_end": lng_end, "remaining_seats": remaining_seats }));
        }
    }

    Ok(Json(json!({ "rides": found_rides })))
}



async fn get_n_remaining_seats(pool: &PgPool, ride_id: i32, n_seats: i32) -> Result<i32> {

    let (n_stops,): (i32,) = sqlx::query_as(
        "SELECT COUNT(*)::INT FROM ride_stop WHERE ride_id = $1"
    )
    .bind(ride_id)
    .fetch_one(pool)
    .await
    .map_err(internal_err)?;

    Ok(n_seats - n_stops)
}


