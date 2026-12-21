"""Windows-safe Uvicorn launcher for the local AI Server (SelectorEventLoop avoids WinError 64)."""

import asyncio
import sys

import uvicorn


def main() -> None:
    """Run FastAPI AI Server with Windows SelectorEventLoop when on win32."""
    loop_arg = asyncio.SelectorEventLoop if sys.platform == "win32" else "auto"
    uvicorn.run(
        "app.main:app",
        host="127.0.0.1",
        port=8000,
        loop=loop_arg,
    )


if __name__ == "__main__":
    main()
