# Road Comfort Navigator

Welcome to the **Road Comfort Navigator**, an end-to-end system designed to collect, analyze, and map road network conditions to provide drivers with the most comfortable routes. By leveraging smartphone sensor data (accelerometer and gyroscope), the app detects potholes and bumpy roads, updating a federated "comfort score" map.

## 🚀 Features

- **Real-Time Sensor Ingestion**: The mobile app continuously measures road bumpiness while driving.
- **Smart Routing Engine**: Calculates navigating paths that avoid poorly conditioned road segments and potholes.
- **High-Resolution Road Fragmentation**: Splits roads into 200m segments for precise comfort mapping.
- **Admin Dashboard & Heatmaps**: Visualize road quality across the city via a web-based dashboard and mobile heatmaps.
- **Resilient Backend architecture**: FastAPI-based backend with OSRM integration and exponential backoff retries.

## 🔗 Deployment Links

- **Backend API (Ngrok Tunnel)**: [https://nonepical-runny-cruz.ngrok-free.dev](https://nonepical-runny-cruz.ngrok-free.dev)
*(Note: Ngrok generates ephemeral URLs. If the tunnel restarts, this URL will change. The backend includes a `tunnel.py` script to manage this.)* 
- **Admin Dashboard**: Hosted at the root of the backend API (e.g., `https://nonepical-runny-cruz.ngrok-free.dev/static/index.html`).

## 📂 Project Structure

- `ml-pipeline/backend/`: Python FastAPI backend. Handles data ingestion, database management, and OSRM routing requests.
- `ml-pipeline/mobile-app/`: React Native (Expo) mobile application for sensor collection and navigation.
- `RoadCondition/` & `Pothole/`: Datasets and exploratory data analysis scripts related to road quality.

## 🛠️ Getting Started

### 1. Running the Backend
```bash
cd ml-pipeline/backend
pip install -r requirements.txt
python main.py
```
*To expose the backend publicly, open a new terminal and run:*
```bash
cd ml-pipeline/backend
python tunnel.py
```

### 2. Running the Mobile App
```bash
cd ml-pipeline/mobile-app
npm install
npx expo start
```
*Once the app is running, go to the Settings panel in the app and paste your Backend URL (e.g., the Ngrok public URL).*

## 🤝 Contributing
Contributions, issues, and feature requests are welcome! Feel free to check the issues page.
