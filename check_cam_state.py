import sys
for mod in list(sys.modules.keys()):
    if 'app' in mod or 'decouple' in mod or 'config' in mod:
        del sys.modules[mod]

sys.path.insert(0, 'C:/Users/HP/Documents/Capstone/project-aeris/ai-service')
from app.core.camera_manager import CameraManager

mgr = CameraManager()
cameras = mgr.get_all_cameras()
print('Registered cameras:', len(cameras))
for cam in cameras:
    if cam:
        print(f'  Camera {cam["camera_id"]}: status={cam["status"]}, connected={cam["connected"]}, detecting={cam["detecting"]}')

print('Auto-registered:', mgr._auto_registered)
print('Auto-register failed:', mgr._auto_register_failed_at)