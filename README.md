# SunSync Solar Tracker V2 🌞

An advanced dual-axis solar tracking system with MPPT optimization, real-time monitoring dashboard, and IoT connectivity.

![Solar Tracker](https://img.shields.io/badge/Platform-ESP32-blue)
![Python](https://img.shields.io/badge/Backend-Python%203.8+-green)
![License](https://img.shields.io/badge/License-MIT-yellow)

## Features

### Hardware Control
- **Dual-Axis Tracking**: Azimuth (0-360°) and Elevation (0-90°) control
- **MPPT Optimization**: Maximum Power Point Tracking using Perturb & Observe algorithm
- **Multiple Tracking Modes**:
  - AUTO: LDR sensor-based sun tracking
  - MPPT: Power optimization mode
  - MANUAL: Direct position control
  - SCHEDULE: Time-based positioning
  - STANDBY: Power-saving mode

### IoT & Connectivity
- **WiFi Enabled**: ESP32-based wireless connectivity
- **WebSocket**: Real-time data streaming
- **REST API**: Full control via HTTP endpoints
- **Weather Integration**: OpenWeatherMap API for cloud prediction

### Monitoring Dashboard
- **Real-time Metrics**: Power, voltage, current, efficiency
- **Interactive Charts**: Historical data visualization with Chart.js
- **Position Visualization**: Sun position and panel orientation display
- **Mobile Responsive**: Works on desktop, tablet, and mobile

### Simulation Mode
- **No Hardware Required**: Full demo mode for testing without physical components
- **Realistic Data**: Sun position calculation based on location and time
- **Perfect for Demos**: Showcase functionality without ESP32

## System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                    SunSync Solar Tracker V2                      │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────────┐  │
│  │   ESP32      │◄──►│   Flask      │◄──►│   Web Dashboard  │  │
│  │   Firmware   │    │   Backend    │    │   (HTML/CSS/JS)  │  │
│  └──────────────┘    └──────────────┘    └──────────────────┘  │
│         │                   │                     │             │
│         ▼                   ▼                     ▼             │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────────┐  │
│  │ • Servo      │    │ • REST API   │    │ • Real-time      │  │
│  │   Motors     │    │ • WebSocket  │    │   Charts         │  │
│  │ • LDR        │    │ • Weather    │    │ • Control Panel  │  │
│  │   Sensors    │    │   API        │    │ • Settings       │  │
│  │ • Voltage/   │    │ • Simulation │    │ • Analytics      │  │
│  │   Current    │    │   Mode       │    │                  │  │
│  └──────────────┘    └──────────────┘    └──────────────────┘  │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

## Hardware Requirements

### Components
| Component | Specification | Quantity |
|-----------|---------------|----------|
| ESP32 DevKit | 38-pin or 30-pin | 1 |
| Servo Motor (Azimuth) | MG996R or similar | 1 |
| Servo Motor (Elevation) | MG996R or similar | 1 |
| LDR Sensors | 5mm photoresistors | 4 |
| Voltage Sensor | 0-25V DC | 1 |
| Current Sensor | ACS712 (20A) | 1 |
| Solar Panel | 12V/300W (or any size) | 1 |
| Resistors | 10kΩ (for LDR dividers) | 4 |
| Power Supply | 5V/3A for ESP32 | 1 |

### Wiring Diagram

```
ESP32 GPIO Connections:
├── GPIO 18 → Azimuth Servo (PWM)
├── GPIO 19 → Elevation Servo (PWM)
├── GPIO 34 → LDR Top-Left (ADC)
├── GPIO 35 → LDR Top-Right (ADC)
├── GPIO 32 → LDR Bottom-Left (ADC)
├── GPIO 33 → LDR Bottom-Right (ADC)
├── GPIO 36 → Voltage Sensor (ADC)
├── GPIO 39 → Current Sensor (ADC)
└── GND/3.3V → Sensor power
```

## Installation

### 1. Clone Repository
```bash
git clone https://github.com/harrissohail6/SunSync-Solar-Tracker-V2.git
cd SunSync-Solar-Tracker-V2
```

### 2. ESP32 Firmware

1. Open `firmware/solar_tracker.ino` in Arduino IDE
2. Install required libraries:
   - ESP32 Board Package
   - ESPAsyncWebServer
   - ArduinoJson
3. Configure WiFi credentials:
   ```cpp
   const char* ssid = "YOUR_WIFI_SSID";
   const char* password = "YOUR_WIFI_PASSWORD";
   ```
4. Upload to ESP32

### 3. Python Backend

```bash
cd backend
pip install -r requirements.txt
python app.py
```

The backend will start on `http://localhost:5000`

### 4. Dashboard

Open `dashboard/index.html` in a web browser, or serve via the Flask backend.

## API Reference

### Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/status` | Get current tracker status |
| POST | `/api/mode` | Set tracking mode |
| POST | `/api/control` | Send control commands |
| GET | `/api/solar-position` | Get calculated sun position |
| GET | `/api/weather` | Get weather data |
| POST | `/api/settings` | Update settings |
| GET | `/api/history` | Get historical data |

### Example: Set Mode
```bash
curl -X POST http://localhost:5000/api/mode \
  -H "Content-Type: application/json" \
  -d '{"mode": "MPPT"}'
```

### Example: Manual Position
```bash
curl -X POST http://localhost:5000/api/control \
  -H "Content-Type: application/json" \
  -d '{"action": "set_position", "azimuth": 180, "elevation": 45}'
```

## Configuration

### Backend Settings (`backend/.env`)
```env
# Server
FLASK_HOST=0.0.0.0
FLASK_PORT=5000
DEBUG=true

# Location (for solar calculations)
LATITUDE=31.5204
LONGITUDE=74.3587
TIMEZONE=Asia/Karachi

# Weather API
OPENWEATHER_API_KEY=your_api_key_here

# Tracker
SIMULATION_MODE=true
PANEL_WATTAGE=300
```

### Dashboard Settings
Configure via Settings page:
- Location coordinates
- Timezone
- Weather API key
- Panel specifications
- Tracking intervals

## MPPT Algorithm

The system uses the Perturb & Observe (P&O) algorithm for maximum power point tracking:

```
┌─────────────────────────────────────────────┐
│           MPPT P&O Algorithm                │
├─────────────────────────────────────────────┤
│                                             │
│  1. Measure current power (P = V × I)       │
│  2. Compare with previous power             │
│  3. If P > P_prev:                          │
│     - Continue in same direction            │
│  4. If P < P_prev:                          │
│     - Reverse direction                     │
│  5. Adjust position by step size            │
│  6. Repeat                                  │
│                                             │
└─────────────────────────────────────────────┘
```

## Dashboard Screenshots

### Main Dashboard
- Real-time power metrics
- Sun position visualization
- Energy production graphs
- System status indicators

### Control Panel
- Mode selection (AUTO/MPPT/MANUAL/SCHEDULE/STANDBY)
- Manual azimuth/elevation sliders
- Quick position presets
- Emergency stop button

### Analytics
- Historical power generation
- Daily/weekly/monthly trends
- Efficiency analysis
- Export data options

## Simulation Mode

For demo without hardware, enable simulation mode:

```python
# In backend/app.py
SIMULATION_MODE = True
```

Or set environment variable:
```bash
export SIMULATION_MODE=true
python app.py
```

Simulation features:
- Realistic sun movement based on time and location
- Simulated power output with day/night cycle
- Random cloud cover effects
- All dashboard features work normally

## Project Structure

```
SunSync-Solar-Tracker-V2/
├── firmware/
│   └── solar_tracker.ino      # ESP32 Arduino firmware
├── backend/
│   ├── app.py                 # Flask API server
│   └── requirements.txt       # Python dependencies
├── dashboard/
│   ├── index.html             # Main dashboard HTML
│   ├── css/
│   │   └── dashboard.css      # Dashboard styles
│   └── js/
│       └── dashboard.js       # Dashboard JavaScript
├── docs/
│   ├── wiring-diagram.png
│   └── api-reference.md
├── README.md
└── LICENSE
```

## Performance Metrics

| Metric | Without Tracking | With SunSync |
|--------|-----------------|--------------|
| Daily Energy | ~4.5 kWh | ~6.2 kWh |
| Efficiency Gain | Baseline | +35-40% |
| Peak Power Duration | 2-3 hours | 6-8 hours |

## Contributing

1. Fork the repository
2. Create feature branch (`git checkout -b feature/amazing-feature`)
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feature/amazing-feature`)
5. Open Pull Request

## Future Enhancements

- [ ] Machine learning for predictive tracking
- [ ] Battery management integration
- [ ] Grid-tie inverter monitoring
- [ ] Mobile app (React Native)
- [ ] Multi-panel array support
- [ ] Cloud data storage and analytics

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Author

**Haris Sohail**
- Portfolio: [harrissohail6.github.io](https://harrissohail6.github.io)
- GitHub: [@harrissohail6](https://github.com/harrissohail6)

## Acknowledgments

- ESP32 community for excellent documentation
- Chart.js for beautiful data visualization
- OpenWeatherMap for weather API
- Solar energy enthusiasts worldwide

---

⭐ If you found this project helpful, please give it a star!
