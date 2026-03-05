import numpy as np
data = np.load('c:/Users/pravin raj/OneDrive/Desktop/comfort-based-road-selector/ml-pipeline/training/processed_data.npz')
print(f'Shape: {data["X"].shape}')
print(f'Distribution: {np.bincount(data["y"])}')
