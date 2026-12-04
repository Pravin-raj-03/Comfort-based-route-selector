from pathlib import Path
import numpy as np
data = np.load(str(Path(__file__).resolve().parents[2] / "ml-pipeline/training/processed_data.npz"))
print(f'Shape: {data["X"].shape}')
print(f'Distribution: {np.bincount(data["y"])}')
