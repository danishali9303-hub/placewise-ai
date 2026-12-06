"""One-command launcher for PlaceWise v7 Blueprint Edition.
Run:  python run.py"""
import threading
import time
import webbrowser
import uvicorn


def open_browser():
    time.sleep(2.0)
    webbrowser.open("http://127.0.0.1:8000")


if __name__ == "__main__":
    print("\n" + "=" * 66)
    print("  PlaceWise v7 Blueprint — Placement Intelligence Platform")
    print("  Web App:      http://127.0.0.1:8000")
    print("  Swagger API:  http://127.0.0.1:8000/docs")
    print("  Press CTRL+C in this window to stop the server.")
    print("=" * 66 + "\n")
    threading.Thread(target=open_browser, daemon=True).start()
    uvicorn.run("backend.main:app", host="127.0.0.1", port=8000, reload=False)
