import numpy as np
from inference.pipeline import RoadComfortPipeline
import torch
import os

def test_inference():
    # Paths
    model_dir = "c:/Users/pravin raj/OneDrive/Desktop/comfort-based-road-selector/ml-pipeline/inference/models"
    lstm_path = os.path.join(model_dir, "lstm_encoder_best.pt")
    rf_path = os.path.join(model_dir, "rf_classifier.pkl")
    scaler_path = os.path.join(model_dir, "scaler.pkl")
    
    # Initialize pipeline
    print("Initializing pipeline...")
    pipeline = RoadComfortPipeline(
        lstm_encoder_path=lstm_path,
        rf_classifier_path=rf_path,
        scaler_path=scaler_path,
        device="cpu" # Testing on CPU
    )
    
    # Load sample data
    data_path = "c:/Users/pravin raj/OneDrive/Desktop/comfort-based-road-selector/ml-pipeline/training/processed_data.npz"
    data = np.load(data_path)
    X = data['X']
    y = data['y']
    
    # Test on a few samples
    # Sample 0: Likely normal if y[0] == 0
    # Find a sample where y == 1 to test pothole detection
    pothole_indices = np.where(y == 1)[0]
    normal_indices = np.where(y == 0)[0]
    
    test_indices = []
    if len(normal_indices) > 0: test_indices.append(normal_indices[0])
    if len(pothole_indices) > 0: test_indices.append(pothole_indices[0])
    
    print("\nRunning test predictions:")
    for idx in test_indices:
        window = X[idx]
        true_label = y[idx]
        
        result = pipeline.predict(window, speed=10.0, heading=0.0)
        
        print(f"Sample Index: {idx}")
        print(f"  True Label: {'Pothole/Bad' if true_label == 1 else 'Good'}")
        print(f"  Detected:   {'Pothole/Bad' if result['pothole'] else 'Good'}")
        print(f"  Comfort Score: {result['comfort_score']:.4f} / 1.0")
        print(f"  Confidence:    {result['confidence']:.4f}")
        print("-" * 30)

if __name__ == "__main__":
    test_inference()
