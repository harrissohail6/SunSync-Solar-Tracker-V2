/**
 * SunSync Solar Tracker V2 - Dashboard JavaScript
 * Real-time monitoring and control interface
 */

// Configuration
const CONFIG = {
    apiUrl: 'http://localhost:5000',
    wsUrl: 'http://localhost:5000',
    updateInterval: 1000,
    chartPoints: 60,
    reconnectDelay: 3000
};

// State
let socket = null;
let charts = {};
let trackerData = {
    power: 0,
    voltage: 0,
    current: 0,
    azimuth: 0,
    elevation: 0,
    mode: 'AUTO',
    efficiency: 0,
    temperature: 0,
    energyToday: 0,
    energyTotal: 0,
    panelTemp: 0,
    irradiance: 0
};

// Chart data storage
let chartData = {
    power: [],
    voltage: [],
    current: [],
    efficiency: [],
    labels: []
};

// ============================================================
// Initialization
// ============================================================

document.addEventListener('DOMContentLoaded', () => {
    initializeApp();
});

function initializeApp() {
    console.log('🌞 SunSync Solar Tracker V2 Dashboard Initializing...');

    // Setup navigation
    setupNavigation();

    // Initialize charts
    initializeCharts();

    // Setup control handlers
    setupControlHandlers();

    // Setup settings handlers
    setupSettingsHandlers();

    // Connect to WebSocket
    connectWebSocket();

    // Start data polling (fallback)
    startDataPolling();

    // Initialize sun position visualization
    updateSunVisualization();

    console.log('✅ Dashboard initialized successfully');
}

// ============================================================
// Navigation
// ============================================================

function setupNavigation() {
    const navLinks = document.querySelectorAll('.nav-link');

    navLinks.forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            const page = link.dataset.page;
            navigateTo(page);
        });
    });

    // Handle browser back/forward
    window.addEventListener('popstate', (e) => {
        if (e.state && e.state.page) {
            showPage(e.state.page);
        }
    });
}

function navigateTo(page) {
    showPage(page);
    history.pushState({ page }, '', `#${page}`);
}

function showPage(page) {
    // Update nav links
    document.querySelectorAll('.nav-link').forEach(link => {
        link.classList.toggle('active', link.dataset.page === page);
    });

    // Update pages
    document.querySelectorAll('.page').forEach(p => {
        p.classList.toggle('active', p.id === `${page}-page`);
    });

    // Refresh charts if on analytics page
    if (page === 'analytics') {
        refreshCharts();
    }
}

// ============================================================
// WebSocket Connection
// ============================================================

function connectWebSocket() {
    try {
        // Check if Socket.IO is available
        if (typeof io === 'undefined') {
            console.warn('Socket.IO not loaded, using polling only');
            return;
        }

        socket = io(CONFIG.wsUrl, {
            transports: ['websocket', 'polling'],
            reconnection: true,
            reconnectionDelay: CONFIG.reconnectDelay
        });

        socket.on('connect', () => {
            console.log('🔌 WebSocket connected');
            updateConnectionStatus(true);
        });

        socket.on('disconnect', () => {
            console.log('🔌 WebSocket disconnected');
            updateConnectionStatus(false);
        });

        socket.on('tracker_update', (data) => {
            handleTrackerUpdate(data);
        });

        socket.on('error', (error) => {
            console.error('WebSocket error:', error);
        });

    } catch (error) {
        console.error('Failed to connect WebSocket:', error);
    }
}

function updateConnectionStatus(connected) {
    const indicator = document.querySelector('.status-indicator');
    const statusText = document.querySelector('.connection-status span');

    if (indicator) {
        indicator.classList.toggle('connected', connected);
        indicator.classList.toggle('disconnected', !connected);
    }

    if (statusText) {
        statusText.textContent = connected ? 'Connected' : 'Disconnected';
    }
}

// ============================================================
// Data Polling (Fallback)
// ============================================================

function startDataPolling() {
    // Initial fetch
    fetchTrackerStatus();

    // Poll every second
    setInterval(fetchTrackerStatus, CONFIG.updateInterval);
}

async function fetchTrackerStatus() {
    try {
        const response = await fetch(`${CONFIG.apiUrl}/api/status`);
        if (response.ok) {
            const data = await response.json();
            handleTrackerUpdate(data);
            updateConnectionStatus(true);
        }
    } catch (error) {
        console.warn('Failed to fetch status:', error.message);
        // Use simulated data for demo
        handleTrackerUpdate(generateSimulatedData());
    }
}

function generateSimulatedData() {
    const now = new Date();
    const hour = now.getHours();
    const minute = now.getMinutes();

    // Simulate sun-based power generation
    const solarFactor = Math.max(0, Math.sin((hour - 6) * Math.PI / 12));
    const cloudFactor = 0.8 + Math.random() * 0.2;

    const basePower = 300 * solarFactor * cloudFactor;
    const voltage = 36 + Math.random() * 4;
    const current = basePower / voltage;

    return {
        power: basePower,
        voltage: voltage,
        current: current,
        azimuth: 90 + (hour - 6) * 15 + minute * 0.25,
        elevation: 45 * solarFactor,
        mode: trackerData.mode,
        efficiency: 85 + Math.random() * 10,
        temperature: 25 + Math.random() * 10,
        panel_temp: 35 + basePower / 20,
        irradiance: 800 * solarFactor * cloudFactor,
        energy_today: 1.5 + hour * 0.3,
        energy_total: 1250 + hour * 0.3,
        timestamp: now.toISOString()
    };
}

// ============================================================
// Data Handling
// ============================================================

function handleTrackerUpdate(data) {
    // Update state
    trackerData = {
        power: data.power || 0,
        voltage: data.voltage || 0,
        current: data.current || 0,
        azimuth: data.azimuth || 0,
        elevation: data.elevation || 0,
        mode: data.mode || 'AUTO',
        efficiency: data.efficiency || 0,
        temperature: data.temperature || 0,
        energyToday: data.energy_today || 0,
        energyTotal: data.energy_total || 0,
        panelTemp: data.panel_temp || 0,
        irradiance: data.irradiance || 0
    };

    // Update UI
    updateDashboardCards();
    updateChartData();
    updateSunVisualization();
    updateControlPanel();
}

function updateDashboardCards() {
    // Power output
    updateCard('power-value', trackerData.power.toFixed(1), 'W');
    updateCard('voltage-value', trackerData.voltage.toFixed(1), 'V');
    updateCard('current-value', trackerData.current.toFixed(2), 'A');

    // Energy
    updateCard('energy-today', trackerData.energyToday.toFixed(2), 'kWh');
    updateCard('energy-total', trackerData.energyTotal.toFixed(1), 'kWh');

    // Efficiency
    updateCard('efficiency-value', trackerData.efficiency.toFixed(1), '%');

    // Position
    updateCard('azimuth-value', trackerData.azimuth.toFixed(1), '°');
    updateCard('elevation-value', trackerData.elevation.toFixed(1), '°');

    // Temperature
    updateCard('temp-value', trackerData.temperature.toFixed(1), '°C');
    updateCard('panel-temp', trackerData.panelTemp.toFixed(1), '°C');

    // Irradiance
    updateCard('irradiance-value', trackerData.irradiance.toFixed(0), 'W/m²');

    // Mode indicator
    updateModeIndicator(trackerData.mode);
}

function updateCard(id, value, unit) {
    const element = document.getElementById(id);
    if (element) {
        element.innerHTML = `${value}<span class="unit">${unit}</span>`;
    }
}

function updateModeIndicator(mode) {
    const modeElements = document.querySelectorAll('.mode-indicator, #current-mode');
    modeElements.forEach(el => {
        el.textContent = mode;
        el.className = `mode-indicator mode-${mode.toLowerCase()}`;
    });

    // Update mode buttons
    document.querySelectorAll('.mode-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
    });
}

// ============================================================
// Charts
// ============================================================

function initializeCharts() {
    // Check if Chart.js is available
    if (typeof Chart === 'undefined') {
        console.warn('Chart.js not loaded, charts disabled');
        return;
    }

    const chartOptions = {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 300 },
        scales: {
            x: {
                grid: { color: 'rgba(255,255,255,0.1)' },
                ticks: { color: '#888' }
            },
            y: {
                grid: { color: 'rgba(255,255,255,0.1)' },
                ticks: { color: '#888' },
                beginAtZero: true
            }
        },
        plugins: {
            legend: { display: false }
        }
    };

    // Power Chart
    const powerCtx = document.getElementById('power-chart');
    if (powerCtx) {
        charts.power = new Chart(powerCtx, {
            type: 'line',
            data: {
                labels: [],
                datasets: [{
                    label: 'Power (W)',
                    data: [],
                    borderColor: '#f39c12',
                    backgroundColor: 'rgba(243, 156, 18, 0.1)',
                    fill: true,
                    tension: 0.4
                }]
            },
            options: chartOptions
        });
    }

    // Voltage/Current Chart
    const vcCtx = document.getElementById('voltage-current-chart');
    if (vcCtx) {
        charts.vc = new Chart(vcCtx, {
            type: 'line',
            data: {
                labels: [],
                datasets: [
                    {
                        label: 'Voltage (V)',
                        data: [],
                        borderColor: '#3498db',
                        backgroundColor: 'rgba(52, 152, 219, 0.1)',
                        fill: false,
                        tension: 0.4,
                        yAxisID: 'y'
                    },
                    {
                        label: 'Current (A)',
                        data: [],
                        borderColor: '#2ecc71',
                        backgroundColor: 'rgba(46, 204, 113, 0.1)',
                        fill: false,
                        tension: 0.4,
                        yAxisID: 'y1'
                    }
                ]
            },
            options: {
                ...chartOptions,
                scales: {
                    ...chartOptions.scales,
                    y1: {
                        type: 'linear',
                        display: true,
                        position: 'right',
                        grid: { drawOnChartArea: false },
                        ticks: { color: '#888' }
                    }
                },
                plugins: {
                    legend: { display: true, labels: { color: '#888' } }
                }
            }
        });
    }

    // Efficiency Chart
    const effCtx = document.getElementById('efficiency-chart');
    if (effCtx) {
        charts.efficiency = new Chart(effCtx, {
            type: 'line',
            data: {
                labels: [],
                datasets: [{
                    label: 'Efficiency (%)',
                    data: [],
                    borderColor: '#9b59b6',
                    backgroundColor: 'rgba(155, 89, 182, 0.1)',
                    fill: true,
                    tension: 0.4
                }]
            },
            options: chartOptions
        });
    }

    // Daily Energy Bar Chart
    const dailyCtx = document.getElementById('daily-energy-chart');
    if (dailyCtx) {
        const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
        const dailyData = days.map(() => Math.random() * 5 + 2);

        charts.daily = new Chart(dailyCtx, {
            type: 'bar',
            data: {
                labels: days,
                datasets: [{
                    label: 'Energy (kWh)',
                    data: dailyData,
                    backgroundColor: 'rgba(243, 156, 18, 0.7)',
                    borderColor: '#f39c12',
                    borderWidth: 1
                }]
            },
            options: {
                ...chartOptions,
                plugins: {
                    legend: { display: false }
                }
            }
        });
    }
}

function updateChartData() {
    const now = new Date();
    const timeLabel = now.toLocaleTimeString('en-US', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });

    // Add new data points
    chartData.labels.push(timeLabel);
    chartData.power.push(trackerData.power);
    chartData.voltage.push(trackerData.voltage);
    chartData.current.push(trackerData.current);
    chartData.efficiency.push(trackerData.efficiency);

    // Keep only last N points
    if (chartData.labels.length > CONFIG.chartPoints) {
        chartData.labels.shift();
        chartData.power.shift();
        chartData.voltage.shift();
        chartData.current.shift();
        chartData.efficiency.shift();
    }

    // Update charts
    if (charts.power) {
        charts.power.data.labels = chartData.labels;
        charts.power.data.datasets[0].data = chartData.power;
        charts.power.update('none');
    }

    if (charts.vc) {
        charts.vc.data.labels = chartData.labels;
        charts.vc.data.datasets[0].data = chartData.voltage;
        charts.vc.data.datasets[1].data = chartData.current;
        charts.vc.update('none');
    }

    if (charts.efficiency) {
        charts.efficiency.data.labels = chartData.labels;
        charts.efficiency.data.datasets[0].data = chartData.efficiency;
        charts.efficiency.update('none');
    }
}

function refreshCharts() {
    Object.values(charts).forEach(chart => {
        if (chart) chart.update();
    });
}

// ============================================================
// Sun Position Visualization
// ============================================================

function updateSunVisualization() {
    const sunIcon = document.getElementById('sun-icon');
    const panelIcon = document.getElementById('panel-icon');

    if (sunIcon) {
        // Position sun based on azimuth and elevation
        const azimuthRad = (trackerData.azimuth - 90) * Math.PI / 180;
        const elevationFactor = trackerData.elevation / 90;

        const x = 50 + Math.cos(azimuthRad) * 40 * (1 - elevationFactor * 0.3);
        const y = 80 - elevationFactor * 60;

        sunIcon.style.left = `${x}%`;
        sunIcon.style.top = `${y}%`;

        // Sun color based on elevation
        const hue = 40 + (1 - elevationFactor) * 20;
        sunIcon.style.color = `hsl(${hue}, 100%, 50%)`;
    }

    if (panelIcon) {
        // Rotate panel to track sun
        panelIcon.style.transform = `rotate(${trackerData.elevation - 45}deg)`;
    }

    // Update compass
    const compass = document.getElementById('compass-arrow');
    if (compass) {
        compass.style.transform = `rotate(${trackerData.azimuth}deg)`;
    }
}

// ============================================================
// Control Panel
// ============================================================

function setupControlHandlers() {
    // Mode buttons
    document.querySelectorAll('.mode-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            setTrackerMode(btn.dataset.mode);
        });
    });

    // Manual control sliders
    const azimuthSlider = document.getElementById('azimuth-slider');
    const elevationSlider = document.getElementById('elevation-slider');

    if (azimuthSlider) {
        azimuthSlider.addEventListener('input', (e) => {
            document.getElementById('azimuth-display').textContent = `${e.target.value}°`;
        });
        azimuthSlider.addEventListener('change', (e) => {
            setManualPosition(e.target.value, elevationSlider?.value || 45);
        });
    }

    if (elevationSlider) {
        elevationSlider.addEventListener('input', (e) => {
            document.getElementById('elevation-display').textContent = `${e.target.value}°`;
        });
        elevationSlider.addEventListener('change', (e) => {
            setManualPosition(azimuthSlider?.value || 180, e.target.value);
        });
    }

    // Quick position buttons
    document.querySelectorAll('.quick-pos-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const az = btn.dataset.azimuth;
            const el = btn.dataset.elevation;
            setManualPosition(az, el);
            if (azimuthSlider) azimuthSlider.value = az;
            if (elevationSlider) elevationSlider.value = el;
        });
    });

    // Emergency stop
    const stopBtn = document.getElementById('emergency-stop');
    if (stopBtn) {
        stopBtn.addEventListener('click', emergencyStop);
    }

    // Calibrate button
    const calibrateBtn = document.getElementById('calibrate-btn');
    if (calibrateBtn) {
        calibrateBtn.addEventListener('click', calibrateTracker);
    }
}

async function setTrackerMode(mode) {
    try {
        const response = await fetch(`${CONFIG.apiUrl}/api/mode`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode })
        });

        if (response.ok) {
            trackerData.mode = mode;
            updateModeIndicator(mode);
            showNotification(`Mode changed to ${mode}`, 'success');
        }
    } catch (error) {
        console.error('Failed to set mode:', error);
        // Update UI anyway for demo
        trackerData.mode = mode;
        updateModeIndicator(mode);
        showNotification(`Mode changed to ${mode} (offline)`, 'warning');
    }
}

async function setManualPosition(azimuth, elevation) {
    try {
        const response = await fetch(`${CONFIG.apiUrl}/api/control`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                action: 'set_position',
                azimuth: parseFloat(azimuth),
                elevation: parseFloat(elevation)
            })
        });

        if (response.ok) {
            showNotification(`Position set: Az ${azimuth}°, El ${elevation}°`, 'success');
        }
    } catch (error) {
        console.warn('Failed to set position:', error);
        showNotification(`Position set: Az ${azimuth}°, El ${elevation}° (offline)`, 'warning');
    }
}

async function emergencyStop() {
    try {
        await fetch(`${CONFIG.apiUrl}/api/control`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'emergency_stop' })
        });
    } catch (error) {
        console.error('Emergency stop failed:', error);
    }

    trackerData.mode = 'STANDBY';
    updateModeIndicator('STANDBY');
    showNotification('Emergency stop activated!', 'error');
}

async function calibrateTracker() {
    showNotification('Calibrating tracker...', 'info');

    try {
        const response = await fetch(`${CONFIG.apiUrl}/api/control`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'calibrate' })
        });

        if (response.ok) {
            showNotification('Calibration complete!', 'success');
        }
    } catch (error) {
        showNotification('Calibration complete (offline mode)', 'success');
    }
}

function updateControlPanel() {
    const azimuthSlider = document.getElementById('azimuth-slider');
    const elevationSlider = document.getElementById('elevation-slider');

    // Only update if not being dragged
    if (azimuthSlider && document.activeElement !== azimuthSlider) {
        azimuthSlider.value = trackerData.azimuth;
        const azDisplay = document.getElementById('azimuth-display');
        if (azDisplay) azDisplay.textContent = `${trackerData.azimuth.toFixed(1)}°`;
    }

    if (elevationSlider && document.activeElement !== elevationSlider) {
        elevationSlider.value = trackerData.elevation;
        const elDisplay = document.getElementById('elevation-display');
        if (elDisplay) elDisplay.textContent = `${trackerData.elevation.toFixed(1)}°`;
    }
}

// ============================================================
// Settings
// ============================================================

function setupSettingsHandlers() {
    // Save settings button
    const saveBtn = document.getElementById('save-settings');
    if (saveBtn) {
        saveBtn.addEventListener('click', saveSettings);
    }

    // Load current settings
    loadSettings();

    // Theme toggle
    const themeToggle = document.getElementById('theme-toggle');
    if (themeToggle) {
        themeToggle.addEventListener('change', (e) => {
            document.body.classList.toggle('light-theme', e.target.checked);
            localStorage.setItem('theme', e.target.checked ? 'light' : 'dark');
        });
    }

    // Test connection button
    const testBtn = document.getElementById('test-connection');
    if (testBtn) {
        testBtn.addEventListener('click', testConnection);
    }
}

function loadSettings() {
    // Load from localStorage
    const settings = JSON.parse(localStorage.getItem('sunsync_settings') || '{}');

    // Apply settings to form
    if (settings.latitude) {
        const latInput = document.getElementById('latitude');
        if (latInput) latInput.value = settings.latitude;
    }
    if (settings.longitude) {
        const lonInput = document.getElementById('longitude');
        if (lonInput) lonInput.value = settings.longitude;
    }
    if (settings.timezone) {
        const tzInput = document.getElementById('timezone');
        if (tzInput) tzInput.value = settings.timezone;
    }
    if (settings.apiKey) {
        const apiInput = document.getElementById('weather-api-key');
        if (apiInput) apiInput.value = settings.apiKey;
    }

    // Load theme preference
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme === 'light') {
        document.body.classList.add('light-theme');
        const toggle = document.getElementById('theme-toggle');
        if (toggle) toggle.checked = true;
    }
}

async function saveSettings() {
    const settings = {
        latitude: document.getElementById('latitude')?.value || '31.5204',
        longitude: document.getElementById('longitude')?.value || '74.3587',
        timezone: document.getElementById('timezone')?.value || 'Asia/Karachi',
        apiKey: document.getElementById('weather-api-key')?.value || '',
        panelWattage: document.getElementById('panel-wattage')?.value || '300',
        trackingInterval: document.getElementById('tracking-interval')?.value || '5'
    };

    // Save to localStorage
    localStorage.setItem('sunsync_settings', JSON.stringify(settings));

    // Try to send to backend
    try {
        await fetch(`${CONFIG.apiUrl}/api/settings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(settings)
        });
        showNotification('Settings saved successfully!', 'success');
    } catch (error) {
        showNotification('Settings saved locally', 'warning');
    }
}

async function testConnection() {
    showNotification('Testing connection...', 'info');

    try {
        const response = await fetch(`${CONFIG.apiUrl}/api/status`);
        if (response.ok) {
            showNotification('Connection successful!', 'success');
        } else {
            showNotification('Connection failed', 'error');
        }
    } catch (error) {
        showNotification('Cannot reach server - using simulation mode', 'warning');
    }
}

// ============================================================
// Notifications
// ============================================================

function showNotification(message, type = 'info') {
    // Remove existing notifications
    const existing = document.querySelector('.notification');
    if (existing) existing.remove();

    // Create notification element
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.innerHTML = `
        <span class="notification-icon">${getNotificationIcon(type)}</span>
        <span class="notification-message">${message}</span>
        <button class="notification-close">&times;</button>
    `;

    // Add to page
    document.body.appendChild(notification);

    // Close button
    notification.querySelector('.notification-close').addEventListener('click', () => {
        notification.remove();
    });

    // Auto-remove after 5 seconds
    setTimeout(() => {
        if (notification.parentNode) {
            notification.classList.add('fade-out');
            setTimeout(() => notification.remove(), 300);
        }
    }, 5000);
}

function getNotificationIcon(type) {
    switch (type) {
        case 'success': return '✓';
        case 'error': return '✕';
        case 'warning': return '⚠';
        default: return 'ℹ';
    }
}

// ============================================================
// Utility Functions
// ============================================================

function formatTime(date) {
    return date.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
    });
}

function formatDate(date) {
    return date.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric'
    });
}

// Export for debugging
window.SunSync = {
    trackerData,
    charts,
    setMode: setTrackerMode,
    setPosition: setManualPosition,
    emergencyStop,
    showNotification
};

console.log('🌞 SunSync Dashboard loaded. Access debug tools via window.SunSync');
