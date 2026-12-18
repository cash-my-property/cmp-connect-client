import React, { useCallback, useEffect, useState } from 'react';
import { confirmDialog } from '../../components/common/Feedback';
import QRCode from 'qrcode';
import { Check, Copy, KeyRound, Mail, ShieldCheck, Smartphone, X } from 'lucide-react';
import { cmpConnectApi } from '../../services/cmpConnectApi';

// Apna 2FA (har user ka): OFF · EMAIL (naye device par email code) · APP (authenticator + backup codes)
// GET /auth/2fa · POST /auth/2fa/app/setup → /app/enable · /email/enable · /disable · /backup-codes
const METHOD_LABEL = { OFF: 'Off', EMAIL: 'Email code', APP: 'Authenticator app' };

// Backup code bina dash ke (abcd1234) → abcd-1234; backend sirf dash wala hash milata hai
export function normalizeTwoFactorCode(raw) {
  const c = String(raw || '').trim().toLowerCase();
  return /^[0-9a-f]{8}$/.test(c) ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

export default function MyTwoFactor({ email, onNotice }) {
  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [setup, setSetup] = useState(null); // { secret, otpauthUrl, qr }
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState(null); // naye backup codes — sirf ek dafa
  const [disabling, setDisabling] = useState(false);
  const [password, setPassword] = useState('');
  const [regen, setRegen] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await cmpConnectApi.getMyTwoFactor();
      setStatus(res?.data || { method: 'OFF' });
      setLoadError('');
    } catch (err) {
      setLoadError(err?.message || 'Could not load your two-factor setting.');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const method = status?.method || 'OFF';
  const resetForms = () => { setSetup(null); setCode(''); setDisabling(false); setPassword(''); setRegen(false); setError(''); };

  const startApp = async () => {
    resetForms();
    setBusy('setup');
    try {
      const res = await cmpConnectApi.setupTwoFactorApp();
      const d = res?.data || {};
      const qr = d.otpauthUrl ? await QRCode.toDataURL(d.otpauthUrl, { margin: 1, width: 200 }) : null;
      setSetup({ secret: d.secret, otpauthUrl: d.otpauthUrl, qr });
    } catch (err) {
      setError(err?.message || 'Could not start the authenticator setup.');
    } finally {
      setBusy('');
    }
  };

  const enableApp = async (e) => {
    e.preventDefault();
    setBusy('enable');
    setError('');
    try {
      const res = await cmpConnectApi.enableTwoFactorApp(code);
      setCodes(res?.data?.backupCodes || []);
      setSetup(null);
      setCode('');
      onNotice?.('Authenticator app is on. Save your backup codes.');
      load();
    } catch (err) {
      setError(err?.message || 'That code is not correct.');
    } finally {
      setBusy('');
    }
  };

  const enableEmail = async () => {
    if (method === 'APP' && !await confirmDialog('Switch from the authenticator app to email codes? Your backup codes will stop working.')) return;
    resetForms();
    setBusy('email');
    try {
      await cmpConnectApi.enableTwoFactorEmail();
      onNotice?.('Email codes are on for new devices.');
      load();
    } catch (err) {
      setError(err?.message || 'Could not turn on email codes.');
    } finally {
      setBusy('');
    }
  };

  const disable = async (e) => {
    e.preventDefault();
    setBusy('disable');
    setError('');
    try {
      await cmpConnectApi.disableTwoFactor({ password, code: method === 'APP' ? normalizeTwoFactorCode(code) : undefined });
      resetForms();
      setCodes(null);
      onNotice?.('Two-factor authentication is off for your sign-in.');
      load();
    } catch (err) {
      setError(err?.message || 'Could not turn it off.');
    } finally {
      setBusy('');
    }
  };

  const regenerate = async (e) => {
    e.preventDefault();
    setBusy('regen');
    setError('');
    try {
      const res = await cmpConnectApi.regenerateBackupCodes(code);
      setCodes(res?.data?.backupCodes || []);
      resetForms();
      onNotice?.('New backup codes generated. The old ones no longer work.');
      load();
    } catch (err) {
      setError(err?.message || 'Could not make new backup codes.');
    } finally {
      setBusy('');
    }
  };

  const copyCodes = async () => {
    try {
      await navigator.clipboard.writeText((codes || []).join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard blocked */ }
  };

  const codeInput = (id, label) => (
    <div className="field" style={{ marginBottom: '10px' }}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        inputMode="text"
        autoComplete="one-time-code"
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/[^0-9a-fA-F-]/g, '').slice(0, 9))}
        placeholder="6-digit code"
        style={{ letterSpacing: '0.2em', maxWidth: '220px' }}
      />
    </div>
  );

  return (
    <section style={{ marginBottom: '36px' }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', paddingBottom: '12px', borderBottom: '1px solid var(--cmp-border)' }}>
        <h2 style={{ fontSize: '18px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
          <ShieldCheck size={18} />
          <span>My two-step sign-in</span>
          {status && (
            <span
              className="badge"
              style={{
                background: method !== 'OFF' ? 'var(--cmp-brand)' : 'var(--cmp-surface-sunken)',
                color: method !== 'OFF' ? 'var(--cmp-text-on-brand)' : 'var(--cmp-text-muted)',
                borderRadius: '999px',
                padding: '4px 10px'
              }}
            >
              {METHOD_LABEL[method] || method}
            </span>
          )}
        </h2>
      </div>
      <p className="muted" style={{ margin: '12px 0', fontSize: '14px' }}>
        Protect your own sign-in. When you sign in from a new device you will be asked for a code from your authenticator app or your email.
        {status?.companyRequiresEmailCode && method === 'OFF' && ' Your company already asks everyone for an email code on new devices.'}
      </p>

      {loadError && (
        <p style={{ margin: '0 0 12px', fontSize: '13px', color: 'var(--cmp-danger)' }}>
          {loadError} <button type="button" className="btn btn-outline btn-sm" onClick={load} style={{ marginLeft: 6 }}>Try again</button>
        </p>
      )}

      {/* Backup codes — enable / regenerate ke baad ek dafa */}
      {codes && codes.length > 0 && (
        <div className="card" style={{ padding: '16px 20px', marginBottom: '14px', borderColor: 'var(--cmp-warning)' }}>
          <div className="row" style={{ justifyContent: 'space-between', gap: '8px', alignItems: 'flex-start' }}>
            <div>
              <p style={{ margin: 0, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}><KeyRound size={15} /> Save your backup codes</p>
              <p className="muted" style={{ margin: '4px 0 10px', fontSize: '13px' }}>
                Each code works once if you lose your phone. They will not be shown again.
              </p>
            </div>
            <button type="button" className="icon-button" onClick={() => setCodes(null)} aria-label="I saved them"><X size={16} /></button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: '6px 14px', fontFamily: 'ui-monospace, Menlo, Consolas, monospace', fontSize: '14px' }}>
            {codes.map((c) => <span key={c}>{c}</span>)}
          </div>
          <div className="row" style={{ gap: '8px', marginTop: '12px' }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={copyCodes}>
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy codes'}
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setCodes(null)}>I saved them</button>
          </div>
        </div>
      )}

      {status && (
        <div style={{ display: 'grid', gap: '10px' }}>
          {/* Authenticator */}
          <div className="card" style={{ padding: '14px 20px' }}>
            <div className="row" style={{ gap: '12px', alignItems: 'flex-start' }}>
              <span style={{ width: 32, height: 32, borderRadius: 8, display: 'grid', placeItems: 'center', background: 'var(--cmp-brand-subtle)', color: 'var(--cmp-brand)', flexShrink: 0 }}>
                <Smartphone size={16} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ margin: 0, fontWeight: 700, fontSize: '14px' }}>Authenticator app {method === 'APP' && <span style={{ color: 'var(--cmp-success)' }}>· On</span>}</p>
                <p className="muted" style={{ margin: '2px 0 0', fontSize: '13px' }}>
                  Google Authenticator, Microsoft Authenticator, 1Password and similar. Works without signal.
                  {method === 'APP' && ` ${status.backupCodesLeft ?? 0} backup code${status.backupCodesLeft === 1 ? '' : 's'} left.`}
                </p>

                {setup && (
                  <form onSubmit={enableApp} style={{ marginTop: '14px' }}>
                    <div className="row" style={{ gap: '16px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                      {setup.qr && <img src={setup.qr} alt="QR code for your authenticator app" width={160} height={160} style={{ borderRadius: 8, background: '#fff', padding: 4 }} />}
                      <div style={{ flex: 1, minWidth: 200 }}>
                        <p style={{ margin: '0 0 6px', fontSize: '13px' }}>1. Scan the QR code with your app, or enter this key:</p>
                        <code style={{ display: 'block', wordBreak: 'break-all', fontSize: '13px', padding: '6px 8px', background: 'var(--cmp-surface-sunken)', borderRadius: 6 }}>{setup.secret}</code>
                        {setup.otpauthUrl && <a href={setup.otpauthUrl} style={{ display: 'inline-block', marginTop: 6, fontSize: '12.5px', color: 'var(--cmp-brand)' }}>Open in an authenticator app on this phone</a>}
                        <p style={{ margin: '12px 0 6px', fontSize: '13px' }}>2. Enter the 6-digit code it shows:</p>
                        {codeInput('tfa-enable-code', 'Code from the app')}
                        <div className="row" style={{ gap: '8px' }}>
                          <button type="submit" className="btn btn-primary btn-sm" disabled={busy === 'enable' || !/^\d{6}$/.test(code)}>{busy === 'enable' ? 'Checking…' : 'Turn on'}</button>
                          <button type="button" className="btn btn-outline btn-sm" onClick={resetForms}>Cancel</button>
                        </div>
                      </div>
                    </div>
                  </form>
                )}

                {regen && (
                  <form onSubmit={regenerate} style={{ marginTop: '12px' }}>
                    {codeInput('tfa-regen-code', 'Current code from your app')}
                    <div className="row" style={{ gap: '8px' }}>
                      <button type="submit" className="btn btn-primary btn-sm" disabled={busy === 'regen' || !/^\d{6}$/.test(code)}>{busy === 'regen' ? 'Making…' : 'Make new codes'}</button>
                      <button type="button" className="btn btn-outline btn-sm" onClick={resetForms}>Cancel</button>
                    </div>
                  </form>
                )}
              </div>
              {!setup && !regen && !disabling && (
                method === 'APP' ? (
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => { resetForms(); setRegen(true); }}>New backup codes</button>
                ) : (
                  <button type="button" className="btn btn-primary btn-sm" onClick={startApp} disabled={busy === 'setup'}>{busy === 'setup' ? 'Starting…' : 'Set up'}</button>
                )
              )}
            </div>
          </div>

          {/* Email */}
          <div className="card" style={{ padding: '14px 20px' }}>
            <div className="row" style={{ gap: '12px', alignItems: 'flex-start' }}>
              <span style={{ width: 32, height: 32, borderRadius: 8, display: 'grid', placeItems: 'center', background: 'var(--cmp-brand-subtle)', color: 'var(--cmp-brand)', flexShrink: 0 }}>
                <Mail size={16} />
              </span>
              <div style={{ flex: 1 }}>
                <p style={{ margin: 0, fontWeight: 700, fontSize: '14px' }}>Email code {method === 'EMAIL' && <span style={{ color: 'var(--cmp-success)' }}>· On</span>}</p>
                <p className="muted" style={{ margin: '2px 0 0', fontSize: '13px' }}>
                  A 6-digit code goes to {email || 'your sign-in email'} when you sign in from a new device.
                </p>
              </div>
              {method !== 'EMAIL' && !setup && !disabling && (
                <button type="button" className="btn btn-outline btn-sm" onClick={enableEmail} disabled={busy === 'email'}>{busy === 'email' ? 'Saving…' : 'Use email'}</button>
              )}
            </div>
          </div>

          {/* Band karna */}
          {method !== 'OFF' && (
            disabling ? (
              <form onSubmit={disable} className="card" style={{ padding: '14px 20px' }}>
                <p style={{ margin: '0 0 10px', fontWeight: 700, fontSize: '14px' }}>Turn off two-step sign-in</p>
                <div className="field" style={{ marginBottom: '10px' }}>
                  <label htmlFor="tfa-off-pw">Your password</label>
                  <input id="tfa-off-pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ maxWidth: '320px' }} />
                </div>
                {method === 'APP' && codeInput('tfa-off-code', 'Code from your app (or a backup code)')}
                <div className="row" style={{ gap: '8px' }}>
                  <button type="submit" className="btn btn-sm" style={{ background: 'var(--cmp-danger)', color: '#fff' }} disabled={busy === 'disable' || !password || (method === 'APP' && code.length < 6)}>
                    {busy === 'disable' ? 'Turning off…' : 'Turn off'}
                  </button>
                  <button type="button" className="btn btn-outline btn-sm" onClick={resetForms}>Cancel</button>
                </div>
              </form>
            ) : (
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--cmp-danger)' }} onClick={() => { resetForms(); setDisabling(true); }}>
                  Turn off two-step sign-in
                </button>
              </div>
            )
          )}
        </div>
      )}

      {error && <p role="alert" style={{ margin: '10px 0 0', fontSize: '13px', color: 'var(--cmp-danger)' }}>{error}</p>}
    </section>
  );
}
