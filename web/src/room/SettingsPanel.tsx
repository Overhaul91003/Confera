import { useMediaDeviceSelect } from '@livekit/components-react';

function DeviceSelect({ kind, label }: { kind: MediaDeviceKind; label: string }) {
  const { devices, activeDeviceId, setActiveMediaDevice } = useMediaDeviceSelect({ kind });
  if (devices.length === 0) return null;
  return (
    <label>
      {label}
      <select value={activeDeviceId} onChange={(e) => void setActiveMediaDevice(e.target.value)}>
        {devices.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label || 'Default'}</option>)}
      </select>
    </label>
  );
}

export function SettingsPanel() {
  return (
    <div className="stack settings">
      <DeviceSelect kind="audioinput" label="Microphone" />
      <DeviceSelect kind="videoinput" label="Camera" />
      <DeviceSelect kind="audiooutput" label="Speaker" />
    </div>
  );
}
