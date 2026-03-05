import numpy as np
from sklearn.model_selection import train_test_split
from pathlib import Path
import logging
from lstm_trainer import train_lstm_encoder, extract_embeddings, load_config
from rf_trainer import train_random_forest, evaluate_random_forest, HandcraftedFeatureExtractor
import torch

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

def main():
    # 1. Load Preprocessed Data
    data_path = Path("c:/Users/pravin raj/OneDrive/Desktop/comfort-based-road-selector/ml-pipeline/training/processed_data.npz")
    if not data_path.exists():
        logger.error(f"Processed data not found at {data_path}. Run data_preprocessor.py first.")
        return

    logger.info("Loading preprocessed dataset...")
    data = np.load(data_path)
    X = data['X']
    y = data['y']
    
    logger.info(f"Dataset shape: {X.shape}, labels: {np.bincount(y)}")

    # 2. Split Data
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, stratify=y, random_state=42
    )
    X_train, X_val, y_train, y_val = train_test_split(
        X_train, y_train, test_size=0.1, stratify=y_train, random_state=42
    )

    # 3. Load Config
    config_path = "c:/Users/pravin raj/OneDrive/Desktop/comfort-based-road-selector/ml-pipeline/config/model_config.yaml"
    config = load_config(config_path)

    # 4. Train LSTM Encoder
    device = "cuda" if torch.cuda.is_available() else "cpu"
    output_dir = "c:/Users/pravin raj/OneDrive/Desktop/comfort-based-road-selector/ml-pipeline/inference/models"
    
    logger.info("Step 1: Training LSTM Encoder...")
    encoder = train_lstm_encoder(
        X_train, y_train, X_val, y_val, 
        config, device=device, output_dir=output_dir
    )

    # 5. Extract LSTM Embeddings
    logger.info("Step 2: Extracting LSTM embeddings...")
    train_embeddings = extract_embeddings(encoder, X_train, device=device)
    test_embeddings = extract_embeddings(encoder, X_test, device=device)

    # 6. Extract Handcrafted Features
    logger.info("Step 3: Extracting handcrafted features...")
    sampling_rate = config['preprocessing'].get('sampling_rate', 5)
    extractor = HandcraftedFeatureExtractor(sampling_rate=sampling_rate)
    
    train_handcrafted = np.array([extractor.extract(w) for w in X_train])
    test_handcrafted = np.array([extractor.extract(w) for w in X_test])

    # 7. Train Random Forest
    logger.info("Step 4: Training Random Forest Classifier...")
    rf_model, scaler = train_random_forest(
        train_embeddings, train_handcrafted, y_train,
        config, output_dir=output_dir
    )

    # 8. Evaluate on Test Set
    logger.info("Step 5: Final Evaluation on Test Set...")
    evaluate_random_forest(
        rf_model, scaler, test_embeddings, test_handcrafted, y_test,
        dataset_name="Final Test Set"
    )

if __name__ == "__main__":
    main()
