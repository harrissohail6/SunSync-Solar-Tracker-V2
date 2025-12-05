"""
SunSync Solar Tracker V2 - Backend API Server
==============================================

Flask-based backend server providing:
- REST API for tracker control
- Weather API integration
- Data logging and analytics
- Simulation mode for demos
- Real-time WebSocket updates

Author: Haris Sohail
License: MIT
"""

from flask import Flask, jsonify, request, render_template, send_from_directory
from flask_cors import CORS
from flask_socketio import SocketIO, emit
import requests
import json
import math
import time
import threading
from datetime import datetime, timedelta
from dataclasses import dataclass, asdict
from typing import List, Optional, Dict, Any
import os
import sqlite3
from pathlib import Path

# ============================================
# CONFIGURATION
# ============================================

app = Flask(__name__, static_folder='../dashboard', static_url_path='')
CORS(app)
socketio = SocketIO(app, cors_allowed_origins="*")

# Configuration
ESP32_IP = os.environ.get('ESP32_IP', 'http://192.168.1.100')
WEATHER_API_KEY = os.environ.get('WEATHER_API_KEY', 'YOUR_API_KEY')
SIMULATION_MODE = os.environ.get('SIMULATION_MODE', 'true').lower() == 'true'

# Database path
DB_PATH = Path(__file__).parent / 'solar_tracker.db'

# ============================================
# DATA MODELS
# ============================================

@dataclass
class TrackerStatus:
    voltage: float = 0.0
    current: float = 0.0
    power: float = 0.0
    azimuth: int = 90
    elevation: int = 45
    temperature: float = 25.0
    humidity: float = 50.0
    mode: str = 'auto'
    wifi: bool = True
    timestamp: float = 0.0


@dataclass
class WeatherData:
    temperature: float = 25.0
    humidity: float = 50.0
    clouds: int = 0
    description: str = "Clear"
    sunrise: int = 0
    sunset: int = 0
    uv_index: float = 5.0
    wind_speed: float = 0.0


@dataclass
class SolarPosition:
    azimuth: float = 180.0
    elevation: float = 45.0
    sunrise: str = "06:00"
    sunset: str = "18:00"
    solar_noon: str = "12:00"


# Global state
current_status = TrackerStatus()
weather_data = WeatherData()
simulation_running = False

# ============================================
# DATABASE FUNCTIONS
# ============================================

def init_db():
    """Initialize SQLite database for data logging."""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    cursor.execute('''
        CREATE TABLE IF NOT EXISTS power_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            voltage REAL,
            current REAL,
            power REAL,
            azimuth INTEGER,
            elevation INTEGER,
            temperature REAL,
            mode TEXT
        )
    ''')

    cursor.execute('''
        CREATE TABLE IF NOT EXISTS daily_stats (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date DATE UNIQUE,
            total_energy_wh REAL,
            peak_power REAL,
            avg_power REAL,
            sun_hours REAL,
            efficiency REAL
        )
    ''')

    conn.commit()
    conn.close()


def log_power_data(status: TrackerStatus):
    """Log power data to database."""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    cursor.execute('''
        INSERT INTO power_log (voltage, current, power, azimuth, elevation, temperature, mode)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    ''', (status.voltage, status.current, status.power,
          status.azimuth, status.elevation, status.temperature, status.mode))

    conn.commit()
    conn.close()


def get_power_history(hours: int = 24) -> List[Dict]:
    """Get power history for the specified number of hours."""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    cursor.execute('''
        SELECT timestamp, voltage, current, power, azimuth, elevation, temperature
        FROM power_log
        WHERE timestamp > datetime('now', ?)
        ORDER BY timestamp ASC
    ''', (f'-{hours} hours',))

    rows = cursor.fetchall()
    conn.close()

    return [{
        'timestamp': row[0],
        'voltage': row[1],
        'current': row[2],
        'power': row[3],
        'azimuth': row[4],
        'elevation': row[5],
        'temperature': row[6]
    } for row in rows]


def get_daily_stats() -> Dict:
    """Get daily statistics."""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    # Today's stats
    cursor.execute('''
        SELECT
            SUM(power) / 60.0 as energy_wh,
            MAX(power) as peak_power,
            AVG(power) as avg_power,
            COUNT(*) as readings
        FROM power_log
        WHERE DATE(timestamp) = DATE('now')
    ''')

    row = cursor.fetchone()
    conn.close()

    return {
        'date': datetime.now().strftime('%Y-%m-%d'),
        'total_energy_wh': row[0] or 0,
        'peak_power': row[1] or 0,
        'avg_power': row[2] or 0,
        'readings': row[3] or 0
    }


# ============================================
# SOLAR POSITION CALCULATIONS
# ============================================

def calculate_solar_position(latitude: float, longitude: float, dt: datetime = None) -> SolarPosition:
    """
    Calculate sun position using simplified solar position algorithm.

    Args:
        latitude: Location latitude in degrees
        longitude: Location longitude in degrees
        dt: Datetime (defaults to now)

    Returns:
        SolarPosition with azimuth and elevation
    """
    if dt is None:
        dt = datetime.now()

    # Day of year
    day_of_year = dt.timetuple().tm_yday

    # Equation of time (minutes)
    b = 2 * math.pi * (day_of_year - 81) / 365
    eot = 9.87 * math.sin(2 * b) - 7.53 * math.cos(b) - 1.5 * math.sin(b)

    # Solar declination (radians)
    declination = 23.45 * math.sin(2 * math.pi * (284 + day_of_year) / 365)
    declination_rad = math.radians(declination)

    # Time correction
    lstm = 15 * round(longitude / 15)  # Local Standard Time Meridian
    tc = 4 * (longitude - lstm) + eot  # Time correction in minutes

    # Local solar time
    local_time = dt.hour + dt.minute / 60 + tc / 60
    hour_angle = 15 * (local_time - 12)  # degrees
    hour_angle_rad = math.radians(hour_angle)

    # Convert latitude to radians
    lat_rad = math.radians(latitude)

    # Solar elevation angle
    sin_elevation = (math.sin(lat_rad) * math.sin(declination_rad) +
                    math.cos(lat_rad) * math.cos(declination_rad) * math.cos(hour_angle_rad))
    elevation = math.degrees(math.asin(sin_elevation))

    # Solar azimuth angle
    cos_azimuth = ((math.sin(declination_rad) - math.sin(lat_rad) * sin_elevation) /
                   (math.cos(lat_rad) * math.cos(math.radians(elevation))))
    cos_azimuth = max(-1, min(1, cos_azimuth))  # Clamp to [-1, 1]
    azimuth = math.degrees(math.acos(cos_azimuth))

    if hour_angle > 0:
        azimuth = 360 - azimuth

    # Calculate sunrise/sunset
    cos_hour_angle = -math.tan(lat_rad) * math.tan(declination_rad)
    cos_hour_angle = max(-1, min(1, cos_hour_angle))

    if abs(cos_hour_angle) <= 1:
        sunrise_hour_angle = math.degrees(math.acos(cos_hour_angle))
        sunrise_time = 12 - sunrise_hour_angle / 15 - tc / 60
        sunset_time = 12 + sunrise_hour_angle / 15 - tc / 60

        sunrise_str = f"{int(sunrise_time):02d}:{int((sunrise_time % 1) * 60):02d}"
        sunset_str = f"{int(sunset_time):02d}:{int((sunset_time % 1) * 60):02d}"
    else:
        sunrise_str = "N/A"
        sunset_str = "N/A"

    return SolarPosition(
        azimuth=round(azimuth, 2),
        elevation=round(max(0, elevation), 2),
        sunrise=sunrise_str,
        sunset=sunset_str,
        solar_noon="12:00"
    )


# ============================================
# WEATHER API INTEGRATION
# ============================================

def fetch_weather(latitude: float, longitude: float) -> WeatherData:
    """Fetch weather data from OpenWeatherMap API."""
    global weather_data

    if WEATHER_API_KEY == 'YOUR_API_KEY':
        # Return simulated weather data
        return WeatherData(
            temperature=25.0 + (datetime.now().hour - 12) * 0.5,
            humidity=50.0,
            clouds=20,
            description="Partly cloudy",
            uv_index=6.0,
            wind_speed=5.0
        )

    try:
        url = f"https://api.openweathermap.org/data/2.5/weather"
        params = {
            'lat': latitude,
            'lon': longitude,
            'appid': WEATHER_API_KEY,
            'units': 'metric'
        }

        response = requests.get(url, params=params, timeout=10)
        data = response.json()

        weather_data = WeatherData(
            temperature=data['main']['temp'],
            humidity=data['main']['humidity'],
            clouds=data['clouds']['all'],
            description=data['weather'][0]['description'],
            sunrise=data['sys']['sunrise'],
            sunset=data['sys']['sunset'],
            wind_speed=data['wind']['speed']
        )

    except Exception as e:
        print(f"Weather API error: {e}")

    return weather_data


# ============================================
# SIMULATION MODE
# ============================================

def simulate_tracker():
    """Simulate solar tracker behavior for demo purposes."""
    global current_status, simulation_running

    simulation_running = True
    start_time = time.time()

    while simulation_running:
        # Simulate time of day (1 real second = 1 simulated minute)
        elapsed = time.time() - start_time
        sim_hour = 6 + (elapsed / 60) % 12  # 6 AM to 6 PM cycle

        # Calculate simulated sun position
        solar_pos = calculate_solar_position(33.6844, 73.0479)  # Islamabad coordinates

        # Simulate panel position tracking sun
        if current_status.mode == 'auto':
            current_status.azimuth = int(solar_pos.azimuth) % 180
            current_status.elevation = int(min(90, max(0, solar_pos.elevation)))

        # Simulate power generation
        hour_factor = math.sin(math.pi * (sim_hour - 6) / 12)  # Peak at noon
        cloud_factor = 1 - (weather_data.clouds / 100) * 0.7
        temp_factor = 1 - max(0, (current_status.temperature - 25) * 0.004)

        base_power = 100  # 100W panel
        current_status.power = base_power * hour_factor * cloud_factor * temp_factor
        current_status.power = max(0, current_status.power + (math.sin(elapsed) * 5))

        # Simulate voltage and current
        if current_status.power > 0:
            current_status.voltage = 17 + (current_status.power / 100) * 3
            current_status.current = current_status.power / current_status.voltage
        else:
            current_status.voltage = 0
            current_status.current = 0

        # Simulate temperature variation
        current_status.temperature = 25 + hour_factor * 10 + math.sin(elapsed / 10) * 2

        current_status.timestamp = time.time()

        # Log data periodically
        if int(elapsed) % 60 == 0:
            log_power_data(current_status)

        # Emit update via WebSocket
        socketio.emit('status_update', asdict(current_status))

        time.sleep(1)


# ============================================
# API ROUTES
# ============================================

@app.route('/')
def index():
    """Serve the dashboard."""
    return send_from_directory(app.static_folder, 'index.html')


@app.route('/api/status')
def get_status():
    """Get current tracker status."""
    global current_status

    if not SIMULATION_MODE:
        # Fetch from real ESP32
        try:
            response = requests.get(f"{ESP32_IP}/api/status", timeout=5)
            data = response.json()
            current_status = TrackerStatus(**data)
        except Exception as e:
            print(f"Error fetching from ESP32: {e}")

    return jsonify(asdict(current_status))


@app.route('/api/control', methods=['POST'])
def control_tracker():
    """Control tracker position."""
    global current_status

    data = request.json

    if 'azimuth' in data:
        current_status.azimuth = max(0, min(180, data['azimuth']))
    if 'elevation' in data:
        current_status.elevation = max(0, min(90, data['elevation']))

    current_status.mode = 'manual'

    if not SIMULATION_MODE:
        try:
            requests.post(f"{ESP32_IP}/api/control", json=data, timeout=5)
        except Exception as e:
            print(f"Error sending to ESP32: {e}")

    return jsonify({'status': 'ok'})


@app.route('/api/mode', methods=['POST'])
def set_mode():
    """Set tracking mode."""
    global current_status

    data = request.json
    mode = data.get('mode', 'auto')

    if mode in ['auto', 'mppt', 'manual', 'schedule', 'standby']:
        current_status.mode = mode

        if not SIMULATION_MODE:
            try:
                requests.post(f"{ESP32_IP}/api/mode", json={'mode': mode}, timeout=5)
            except Exception as e:
                print(f"Error sending to ESP32: {e}")

    return jsonify({'status': 'ok', 'mode': current_status.mode})


@app.route('/api/solar-position')
def get_solar_position():
    """Get calculated solar position."""
    lat = request.args.get('lat', 33.6844, type=float)  # Default: Islamabad
    lon = request.args.get('lon', 73.0479, type=float)

    position = calculate_solar_position(lat, lon)
    return jsonify(asdict(position))


@app.route('/api/weather')
def get_weather():
    """Get weather data."""
    lat = request.args.get('lat', 33.6844, type=float)
    lon = request.args.get('lon', 73.0479, type=float)

    weather = fetch_weather(lat, lon)
    return jsonify(asdict(weather))


@app.route('/api/history')
def get_history():
    """Get power generation history."""
    hours = request.args.get('hours', 24, type=int)
    data = get_power_history(hours)
    return jsonify(data)


@app.route('/api/stats')
def get_stats():
    """Get generation statistics."""
    stats = get_daily_stats()
    return jsonify(stats)


@app.route('/api/analytics')
def get_analytics():
    """Get detailed analytics."""
    stats = get_daily_stats()

    # Calculate efficiency
    expected_power = 100  # Assuming 100W panel
    actual_avg = stats.get('avg_power', 0)
    efficiency = (actual_avg / expected_power * 100) if expected_power > 0 else 0

    return jsonify({
        **stats,
        'efficiency': round(efficiency, 1),
        'tracking_mode': current_status.mode,
        'panel_angle': {
            'azimuth': current_status.azimuth,
            'elevation': current_status.elevation
        },
        'conditions': {
            'temperature': current_status.temperature,
            'clouds': weather_data.clouds
        }
    })


@app.route('/api/simulate/start', methods=['POST'])
def start_simulation():
    """Start simulation mode."""
    global simulation_running

    if not simulation_running:
        thread = threading.Thread(target=simulate_tracker, daemon=True)
        thread.start()

    return jsonify({'status': 'simulation started'})


@app.route('/api/simulate/stop', methods=['POST'])
def stop_simulation():
    """Stop simulation mode."""
    global simulation_running
    simulation_running = False
    return jsonify({'status': 'simulation stopped'})


# ============================================
# WEBSOCKET EVENTS
# ============================================

@socketio.on('connect')
def handle_connect():
    """Handle WebSocket connection."""
    print('Client connected')
    emit('status_update', asdict(current_status))


@socketio.on('disconnect')
def handle_disconnect():
    """Handle WebSocket disconnection."""
    print('Client disconnected')


@socketio.on('request_status')
def handle_status_request():
    """Handle status request from client."""
    emit('status_update', asdict(current_status))


@socketio.on('control')
def handle_control(data):
    """Handle control commands from client."""
    global current_status

    if 'azimuth' in data:
        current_status.azimuth = max(0, min(180, data['azimuth']))
    if 'elevation' in data:
        current_status.elevation = max(0, min(90, data['elevation']))

    current_status.mode = 'manual'
    emit('status_update', asdict(current_status), broadcast=True)


# ============================================
# MAIN
# ============================================

if __name__ == '__main__':
    # Initialize database
    init_db()

    # Start simulation if enabled
    if SIMULATION_MODE:
        print("Starting in SIMULATION MODE")
        thread = threading.Thread(target=simulate_tracker, daemon=True)
        thread.start()

    # Run server
    print("Starting SunSync Solar Tracker Backend...")
    print(f"Dashboard: http://localhost:5000")
    print(f"API: http://localhost:5000/api/status")

    socketio.run(app, host='0.0.0.0', port=5000, debug=True)
