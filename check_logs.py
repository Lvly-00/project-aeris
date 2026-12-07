import os
log_path = os.path.expanduser('~/AppData/Roaming/aeris-cctv/app.log')
with open(log_path, 'r') as f:
    lines = f.readlines()
    for line in lines[-100:]:
        if 'incident' in line.lower() or 'camera' in line.lower() or 'detection' in line.lower() or 'Roboflow' in line:
            print(line.strip())