from pyngrok import ngrok
import time
import os

print("🚀 Starting Road Comfort Tunnel...")

try:
    # Open a HTTP tunnel on port 8080
    public_url = ngrok.connect(8080).public_url
    print(f"\n🌍 PUBLIC BACKEND URL: {public_url}")
    
    # Save to file for easy reading by the agent
    with open("ngrok_url.txt", "w") as f:
        f.write(public_url)
        
    print("👉 Use this URL in your mobile app's backend setting!")
    print("\nPress Ctrl+C to stop the tunnel.")

    while True:
        time.sleep(1)
except KeyboardInterrupt:
    print("\n🛑 Stopping tunnel...")
    ngrok.kill()
    if os.path.exists("ngrok_url.txt"):
        os.remove("ngrok_url.txt")
except Exception as e:
    print(f"❌ Error: {e}")
