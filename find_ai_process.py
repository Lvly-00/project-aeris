import psutil
for proc in psutil.process_iter(['pid', 'name', 'cmdline']):
    try:
        cmdline = ' '.join(proc.info['cmdline'] or [])
        if 'uvicorn' in cmdline or 'main.py' in cmdline or 'ai-service' in cmdline:
            print(f'PID {proc.info["pid"]}: {cmdline[:200]}')
    except:
        pass