import { DeviceCompatibilityReport } from '@/types/lidar';

export async function checkDeviceCompatibility(
  backendConnected: boolean
): Promise<DeviceCompatibilityReport> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      level: 'RED',
      summary: 'Browser runtime environment unavailable.',
      deviceInfo: {
        platform: 'unknown',
        userAgent: 'SSR',
        hardwareConcurrency: 0,
        maxTouchPoints: 0,
        isMobile: false,
        isIOS: false,
        isAndroid: false,
      },
      browserInfo: {
        name: 'Unknown',
        webGL2Supported: false,
        webXRSupported: false,
        mediaDevicesSupported: false,
        webSocketSupported: false,
      },
      cameraPermission: 'unknown',
      lidarHardwareAvailable: false,
      supportedMethods: ['Dataset Upload (PLY, LAS, LAZ, XYZ, PCD)'],
      connectionStatus: 'unavailable',
    };
  }

  const ua = navigator.userAgent || '';
  const platform = navigator.platform || 'Unknown';
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isMobile = isIOS || isAndroid || /Mobi/i.test(ua);

  let browserName = 'Unknown Browser';
  if (ua.includes('Edg/')) browserName = 'Microsoft Edge';
  else if (ua.includes('Chrome/') && !ua.includes('Edg/')) browserName = 'Google Chrome';
  else if (ua.includes('Firefox/')) browserName = 'Mozilla Firefox';
  else if (ua.includes('Safari/') && !ua.includes('Chrome/')) browserName = 'Apple Safari';

  // Check WebGL2
  let webGL2Supported = false;
  try {
    const canvas = document.createElement('canvas');
    webGL2Supported = Boolean(canvas.getContext('webgl2'));
  } catch {
    webGL2Supported = false;
  }

  // Check WebXR depth-sensing support (only exists on select ARCore/XR browsers)
  let webXRSupported = false;
  let webXRDepthAvailable = false;
  if ('xr' in navigator && navigator.xr) {
    webXRSupported = true;
    try {
      const supported = await navigator.xr.isSessionSupported('immersive-ar');
      if (supported) {
        webXRDepthAvailable = true;
      }
    } catch {
      webXRDepthAvailable = false;
    }
  }

  const mediaDevicesSupported = Boolean(
    navigator.mediaDevices && navigator.mediaDevices.getUserMedia
  );
  const webSocketSupported = typeof WebSocket !== 'undefined';

  // Query camera permission without forcing a popup if possible
  let cameraPermission: DeviceCompatibilityReport['cameraPermission'] = 'unknown';
  if (!mediaDevicesSupported) {
    cameraPermission = 'unsupported';
  } else if (navigator.permissions && navigator.permissions.query) {
    try {
      const status = await navigator.permissions.query({
        name: 'camera' as PermissionName,
      });
      if (
        status.state === 'granted' ||
        status.state === 'denied' ||
        status.state === 'prompt'
      ) {
        cameraPermission = status.state;
      }
    } catch {
      cameraPermission = 'prompt';
    }
  } else {
    cameraPermission = 'prompt';
  }

  // Honest LiDAR availability evaluation:
  // Desktop browsers and standard iOS Safari cannot directly expose raw LiDAR depth buffers
  // without either a native ARKit/RoomPlan companion bridge or an ARCore/WebXR Depth session.
  const supportedMethods: string[] = [
    'Dataset Upload (PLY, LAS, LAZ, XYZ, PCD)',
    'External Sensor WebSocket/REST Ingestion Bridge',
  ];

  let level: DeviceCompatibilityReport['level'] = 'RED';
  let lidarHardwareAvailable = false;
  let summary = '';
  let connectionStatus: DeviceCompatibilityReport['connectionStatus'] = 'unavailable';

  if (webXRDepthAvailable && isAndroid) {
    level = 'YELLOW';
    lidarHardwareAvailable = false; // Unverified until an AR session confirms depth-sensing feature
    supportedMethods.unshift('Android ARCore Depth API / WebXR Immersive-AR');
    supportedMethods.push('Native Android Companion App Bridge');
    summary =
      'Android WebXR AR capability detected, but hardware ToF/LiDAR availability requires native ARCore Depth API session verification.';
    connectionStatus = backendConnected ? 'ready-bridge' : 'unavailable';
  } else if (isIOS) {
    level = 'YELLOW';
    lidarHardwareAvailable = false;
    supportedMethods.unshift('Apple ARKit / RoomPlan Companion App Bridge');
    summary =
      'iOS/iPadOS detected. Browser sandbox cannot directly read iPhone/iPad Pro LiDAR; connect via the ARKit/RoomPlan WebSocket bridge.';
    connectionStatus = backendConnected ? 'ready-bridge' : 'unavailable';
  } else if (backendConnected) {
    level = 'RED';
    lidarHardwareAvailable = false;
    summary =
      'No local LiDAR sensor detected on this desktop browser. Upload LiDAR datasets or stream from an external hardware/mobile bridge.';
    connectionStatus = 'ready-bridge';
  } else {
    level = 'RED';
    lidarHardwareAvailable = false;
    summary =
      'LiDAR hardware unavailable on this device and backend streaming bridge is offline.';
    connectionStatus = 'unavailable';
  }

  return {
    level,
    summary,
    deviceInfo: {
      platform,
      userAgent: ua,
      hardwareConcurrency: navigator.hardwareConcurrency || 0,
      maxTouchPoints: navigator.maxTouchPoints || 0,
      isMobile,
      isIOS,
      isAndroid,
    },
    browserInfo: {
      name: browserName,
      webGL2Supported,
      webXRSupported,
      mediaDevicesSupported,
      webSocketSupported,
    },
    cameraPermission,
    lidarHardwareAvailable,
    supportedMethods,
    connectionStatus,
  };
}
