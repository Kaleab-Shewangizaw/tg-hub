'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { readerSignInAction, runRemindersAction, saveApiCredentialsAction, saveBotTokenAction, saveHistoryLimitsAction, sendTestAction, setDeliveryAction, type BotActionState } from '@/app/actions/bot';
import type { HistoryLimits } from '@/server/history';
import type { ReaderStep } from '@/server/reader';

const initial: BotActionState = { ok: false, message: null, error: null };

function Submit({ children, className = 'btn btn-sm', pending: label, name, value }: { children: React.ReactNode; className?: string; pending?: string; name?: string; value?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} name={name} value={value}>
      {pending ? (label ?? 'Working…') : children}
    </button>
  );
}

function Result({ state }: { state: BotActionState }) {
  if (state.error)
    return (
      <p className="err small" role="alert">
        {state.error}
      </p>
    );
  if (state.message)
    return (
      <p className="saved-note small" role="status">
        {state.message}
      </p>
    );
  return null;
}

export function TokenForm({ connected, locked }: { connected: boolean; locked: boolean }) {
  const [state, action] = useActionState(saveBotTokenAction, initial);
  return (
    <form action={action} className="adm-form">
      <div className="field">
        <label htmlFor="bot-token">{connected ? 'Replace bot token' : 'Bot token'}</label>
        <div className="row-form">
          <input
            id="bot-token"
            name="token"
            type="password"
            className="input mono"
            placeholder="123456789:AAH…"
            autoComplete="off"
            spellCheck={false}
            disabled={locked}
            required
          />
          <Submit pending="Checking…">{connected ? 'Replace' : 'Connect'}</Submit>
        </div>
      </div>
      <Result state={state} />
    </form>
  );
}

export function ApiCredentialsForm({ saved }: { saved: boolean }) {
  const [state, action] = useActionState(saveApiCredentialsAction, initial);
  return (
    <form action={action} className="adm-form">
      <div className="field">
        <label htmlFor="api-id">api_id</label>
        <input id="api-id" name="apiId" inputMode="numeric" className="input mono" placeholder="1234567" autoComplete="off" spellCheck={false} required />
      </div>
      <div className="field">
        <label htmlFor="api-hash">api_hash</label>
        <div className="row-form">
          <input id="api-hash" name="apiHash" type="password" className="input mono" placeholder="32 characters" autoComplete="off" spellCheck={false} required />
          <Submit pending="Checking…">{saved ? 'Replace' : 'Save'}</Submit>
        </div>
      </div>
      <Result state={state} />
    </form>
  );
}

/** Admin → Bot → History fetch limits. 0 turns a limit off. */
export function HistoryLimitsForm({ current, defaults }: { current: HistoryLimits; defaults: HistoryLimits }) {
  const [state, action] = useActionState(saveHistoryLimitsAction, initial);
  const isDefault = current.cooldownMinutes === defaults.cooldownMinutes && current.retryMinutes === defaults.retryMinutes && current.dailyPerUser === defaults.dailyPerUser;
  const field = (name: keyof HistoryLimits, label: string, unit: string, hint: string) => (
    <div className="field">
      <label htmlFor={`hl-${name}`}>{label}</label>
      <div className="input-unit">
        <input id={`hl-${name}`} name={name} type="number" min={0} step={1} inputMode="numeric" className="input mono" defaultValue={current[name]} required />
        <span>{unit}</span>
      </div>
      <span className="hint">
        {hint} Default {defaults[name]}. 0 turns it off.
      </span>
    </div>
  );
  return (
    <form action={action} className="adm-form">
      <div className="adm-limits">
        {field('cooldownMinutes', 'Wait after a fetch', 'minutes', 'Before the same channel can be fetched again.')}
        {field('retryMinutes', 'Wait after a failure', 'minutes', 'Before a failed fetch can be retried.')}
        {field('dailyPerUser', 'Fetches per person', 'per day', 'Manual fetches each person may start.')}
      </div>
      <div className="row-form">
        <Submit>Save limits</Submit>
        {!isDefault ? (
          <button type="submit" name="intent" value="reset" className="btn btn-sm btn-ghost" formNoValidate>
            Reset to defaults
          </button>
        ) : null}
      </div>
      <Result state={state} />
    </form>
  );
}

export function DeliveryForm({ current, httpsReady }: { current: 'polling' | 'webhook'; httpsReady: boolean }) {
  const [state, action] = useActionState(setDeliveryAction, initial);
  return (
    <form action={action} className="adm-form">
      <div className="delivery-options">
        <label className="delivery-option">
          <input type="radio" name="delivery" value="polling" defaultChecked={current === 'polling'} />
          <span>
            <strong>Polling</strong>
            <span className="small muted">This server asks Telegram for updates. Works anywhere, including your laptop.</span>
          </span>
        </label>
        <label className="delivery-option">
          <input type="radio" name="delivery" value="webhook" defaultChecked={current === 'webhook'} disabled={!httpsReady} />
          <span>
            <strong>Webhook</strong>
            <span className="small muted">{httpsReady ? 'Telegram calls this server. Best in production.' : 'Needs APP_URL set to a public https:// address.'}</span>
          </span>
        </label>
      </div>
      <div className="adm-form-foot">
        <Result state={state} />
        <Submit>Apply</Submit>
      </div>
    </form>
  );
}

export function TestMessageButton() {
  const [state, action] = useActionState(sendTestAction, initial);
  return (
    <form action={action} className="inline-action">
      <Submit className="btn btn-sm btn-ghost" pending="Sending…">
        Send me a test message
      </Submit>
      <Result state={state} />
    </form>
  );
}

export function RunRemindersButton() {
  const [state, action] = useActionState(runRemindersAction, initial);
  return (
    <form action={action} className="inline-action">
      <Submit className="btn btn-sm btn-ghost" pending="Running…">
        Run reminders now
      </Submit>
      <Result state={state} />
    </form>
  );
}

/** Admin → Bot → Reader account: phone, then the code Telegram sends, then the 2-step password if there is one. */
export function ReaderSignInForm({ start }: { start: ReaderStep }) {
  const [state, action] = useActionState(readerSignInAction, start);
  if (state.step === 'done')
    return (
      <p className="saved-note small" role="status">
        Signed in as {state.account.name}. Reading the reactions on every post now; this takes a few minutes.
      </p>
    );
  const error = state.error ? (
    <p className="err small" role="alert">
      {state.error}
    </p>
  ) : null;
  const startOver = (
    <button type="submit" name="intent" value="cancel" className="btn btn-sm btn-ghost" formNoValidate>
      Start over
    </button>
  );

  if (state.step === 'code')
    return (
      <form action={action} className="adm-form">
        <div className="field">
          <label htmlFor="reader-code">Login code</label>
          <div className="row-form">
            <input id="reader-code" name="code" inputMode="numeric" className="input mono" placeholder="12345" autoComplete="one-time-code" spellCheck={false} autoFocus required />
            <Submit name="intent" value="code" pending="Checking…">
              Sign in
            </Submit>
          </div>
          <span className="hint">{state.via === 'app' ? 'Telegram sent it to the account’s Telegram app, as a message from “Telegram”.' : 'Telegram sent it by SMS.'}</span>
        </div>
        {error}
        {startOver}
      </form>
    );

  if (state.step === 'password')
    return (
      <form action={action} className="adm-form">
        <div className="field">
          <label htmlFor="reader-password">2-step verification password</label>
          <div className="row-form">
            <input id="reader-password" name="password" type="password" className="input" autoComplete="off" autoFocus required />
            <Submit name="intent" value="password" pending="Checking…">
              Sign in
            </Submit>
          </div>
          <span className="hint">This account has a cloud password.{state.hint ? ` Hint: ${state.hint}` : ''}</span>
        </div>
        {error}
        {startOver}
      </form>
    );

  return (
    <form action={action} className="adm-form">
      <div className="field">
        <label htmlFor="reader-phone">Phone number</label>
        <div className="row-form">
          <input id="reader-phone" name="phone" type="tel" className="input mono" placeholder="+251 91 234 5678" autoComplete="off" required />
          <Submit name="intent" value="phone" pending="Sending…">
            Send code
          </Submit>
        </div>
        <span className="hint">The reader account’s number, with its country code.</span>
      </div>
      {error}
    </form>
  );
}
