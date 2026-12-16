import { useState } from 'react';
import { Icon } from '../Icon';
import { Notice, useGuard } from '../ui';
import { type Device, api, usePoll } from './api';

export function Devices() {
  const devices = usePoll<Device[]>('/devices');
  const [code, setCode] = useState<{ code: string; expiresAt: number }>();
  const { err, guard, retry } = useGuard();
  return (
    <section className="card">
      <h2>Paired devices</h2>
      <Notice err={err || devices.error} onRetry={err ? retry : undefined} />
      <div className="actions">
        <button className="tonal" onClick={() => guard(async () => setCode(await api('/pair/code', { method: 'POST' })))}><Icon name="add_link" />Pairing code</button>
        {code && <span className="chip tint hub-code">{code.code}</span>}
        {code && <span className="row-meta">expires {new Date(code.expiresAt).toLocaleTimeString()}</span>}
      </div>
      {devices.value?.map((device) => (
        <div key={device.id} className="row">
          <span className="row-main"><span className="row-title">{device.name}</span><span className="row-meta">paired {new Date(device.pairedAt).toLocaleDateString()} · seen {new Date(device.lastSeenAt).toLocaleString()}</span></span>
          <button className="text danger" onClick={() => confirm(`Revoke ${device.name}?`) && guard(async () => { await api(`/devices/${device.id}`, { method: 'DELETE' }); await devices.reload(); })}>Revoke</button>
        </div>
      ))}
      {devices.value && !devices.value.length && <p className="note">No devices paired.</p>}
    </section>
  );
}
