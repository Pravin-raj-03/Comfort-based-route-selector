import pandas as pd
import numpy as np
import os
from pathlib import Path
from tqdm import tqdm

class DataPreprocessor:
    def __init__(self, window_size=20, overlap=10, pothole_buffer=1.0):
        """
        window_size: Number of samples per window
        overlap: Step size between windows
        pothole_buffer: Seconds around a pothole timestamp to label as Class 1
        """
        self.window_size = window_size
        self.overlap = overlap
        self.pothole_buffer = pothole_buffer
        self.features = ['accelerometerX', 'accelerometerY', 'accelerometerZ', 
                         'gyroX', 'gyroY', 'gyroZ']

    def process_directory(self, base_path):
        X = []
        y = []
        
        base_path = Path(base_path)
        pothole_dir = base_path / "Pothole"
        road_cond_dir = base_path / "RoadCondition"
        
        # Process RoadCondition files
        if road_cond_dir.exists():
            for csv_file in road_cond_dir.glob("*.csv"):
                print(f"Processing {csv_file.name}...")
                df = pd.read_csv(csv_file)
                label = 1 if csv_file.name.startswith("bad") else 0
                
                windows = self._create_windows(df)
                X.extend(windows)
                y.extend([label] * len(windows))
        
        # Process Pothole files
        if pothole_dir.exists():
            for sensor_file in pothole_dir.glob("*_sensors.csv"):
                trip_id = sensor_file.name.split("_")[0]
                pothole_file = pothole_dir / f"{trip_id}_potholes.csv"
                
                if pothole_file.exists():
                    print(f"Processing {sensor_file.name} with {pothole_file.name}...")
                    sensor_df = pd.read_csv(sensor_file)
                    pothole_df = pd.read_csv(pothole_file)
                    pothole_times = pothole_df['timestamp'].values
                    
                    windows, labels = self._create_labeled_windows(sensor_df, pothole_times)
                    X.extend(windows)
                    y.extend(labels)
                    
        return np.array(X), np.array(y)

    def _create_windows(self, df):
        windows = []
        data = df[self.features].values
        
        for i in range(0, len(data) - self.window_size + 1, self.overlap):
            window = data[i:i + self.window_size]
            windows.append(window)
            
        return windows

    def _create_labeled_windows(self, df, pothole_times):
        windows = []
        labels = []
        data = df[self.features].values
        timestamps = df['timestamp'].values
        
        for i in range(0, len(data) - self.window_size + 1, self.overlap):
            window = data[i:i + self.window_size]
            window_times = timestamps[i:i + self.window_size]
            
            # Label as 1 if any pothole timestamp falls within the window + buffer
            is_pothole = 0
            for pt in pothole_times:
                # Check if pothole is near any timestamp in the window
                if np.any((window_times >= pt - self.pothole_buffer) & 
                          (window_times <= pt + self.pothole_buffer)):
                    is_pothole = 1
                    break
            
            windows.append(window)
            labels.append(is_pothole)
            
        return windows, labels

if __name__ == "__main__":
    base_dir = "c:/Users/pravin raj/OneDrive/Desktop/comfort-based-road-selector"
    preprocessor = DataPreprocessor(window_size=20, overlap=10)
    X, y = preprocessor.process_directory(base_dir)
    
    print(f"Total windows: {len(X)}")
    print(f"Class distribution: {np.bincount(y)}")
    
    output_path = Path("c:/Users/pravin raj/OneDrive/Desktop/comfort-based-road-selector/ml-pipeline/training/processed_data.npz")
    np.savez_compressed(output_path, X=X, y=y)
    print(f"Saved processed data to {output_path}")
