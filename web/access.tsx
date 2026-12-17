import { useState } from 'react'
import { UserPlus, Trash2 } from 'lucide-react'
import { Modal, type Row, useData, State } from './ui'

export async function request(path: string, data?: unknown, method?: string) {
  const response = await fetch('/api/v1/' + path, {
    method: method || (data ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', 'X-World-View': 'dashboard' },
    body: JSON.stringify(data),
    credentials: 'same-origin',
  })
  if (!response.ok) {
    if (response.status === 403 && path !== 'me') window.dispatchEvent(new Event('wv-access'))
    throw Error(
      response.status === 403
        ? 'Access denied'
        : response.status === 409
          ? 'That email or name already exists.'
          : (await response.text()).slice(0, 150) || 'Request failed',
    )
  }
  return response.json()
}

export function Login() {
  return (
    <div className="login">
      <button
        type="button"
        onClick={() => {
          try {
            if (location.pathname.startsWith('/sites/'))
              sessionStorage.setItem('wv-return', location.pathname+location.hash)
          } catch {}
          location.assign('/auth/google')
        }}
      >
        <svg viewBox="0 0 48 48" aria-hidden="true" stroke="none">
          <path
            fill="#EA4335"
            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
          />
          <path
            fill="#4285F4"
            d="M47.52 24.55c0-1.57-.14-3.09-.38-4.55H24v9.02h13.2c-.59 3.04-2.31 5.62-4.89 7.35l7.81 6.03c4.55-4.19 7.4-10.35 7.4-17.85z"
          />
          <path
            fill="#FBBC05"
            d="M10.54 28.59A14.45 14.45 0 0 1 9.8 24c0-1.6.27-3.15.74-4.59l-7.98-6.19A23.85 23.85 0 0 0 0 24c0 3.88.93 7.54 2.56 10.78l7.98-6.19z"
          />
          <path
            fill="#34A853"
            d="M24 48c6.47 0 11.91-2.13 16.12-5.6l-7.81-6.03c-2.17 1.45-4.96 2.3-8.31 2.3-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.02C6.51 42.62 14.62 48 24 48z"
          />
        </svg>
        Sign in with Google
      </button>
    </div>
  )
}

export function UsersDialog({ me, close }: { me: Row; close: () => void }) {
  const [revision, refresh] = useState(0),
    [saving, setSaving] = useState(false)
  const [notice, say] = useState(''),
    [failure, fail] = useState('')
  const { data, error, busy } = useData<Row[]>(() => request('users'), [revision])
  async function update(path: string, body: unknown, method: string, message: string) {
    setSaving(true)
    say('')
    fail('')
    try {
      await request(path, body, method)
      refresh((v) => v + 1)
      say(message)
      return true
    } catch (e: any) {
      fail(e.message)
      return false
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal title="Users" close={close} wide>
      <p>
        Everyone has full access to all websites. Admins can also invite people, change roles and remove
        access.
      </p>
      <form
        className="invite"
        onSubmit={async (e) => {
          e.preventDefault()
          const form = e.currentTarget,
            values = new FormData(form)
          const email = String(values.get('email')).trim()
          if (
            await update(
              'users',
              { email, role: values.get('role') },
              'POST',
              email + ' can now sign in with Google.',
            )
          )
            form.reset()
        }}
      >
        <label>
          Google account email
          <input
            name="email"
            required
            type="email"
            maxLength={254}
            placeholder="name@example.com"
            autoComplete="off"
          />
        </label>
        <label>
          Role
          <select name="role">
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <button className="primary" disabled={saving}>
          <UserPlus /> Invite
        </button>
      </form>
      <p>No email is sent. Share the dashboard address with the person you invite.</p>
      {notice && (
        <p role="status" className="success">
          {notice}
        </p>
      )}
      {(failure || error) && (
        <p className="error" role="alert">
          {failure || error}
        </p>
      )}
      {busy && <State busy />}
      {data?.map((u) => (
        <div className="member" key={u.id}>
          <div>
            <b>{u.email}</b>
            {u.id === me.id && ' (you)'}
            <small>
              {u.active ? 'Last login ' + new Date(u.last_login).toLocaleString() : 'Pending first login'}
            </small>
          </div>
          <select
            aria-label={'Role for ' + u.email}
            value={u.role}
            disabled={saving || me.id === u.id}
            onChange={(e) => {
              const role = e.target.value
              void update('users/' + u.id, { role }, 'PUT', 'Updated access for ' + u.email + '.')
            }}
          >
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </select>
          {u.id !== me.id && (
            <button
              className="danger"
              aria-label={'Remove ' + u.email}
              disabled={saving}
              onClick={() => {
                if (confirm('Remove access for ' + u.email + ' and end their sessions?'))
                  void update('users/' + u.id, undefined, 'DELETE', 'Removed access for ' + u.email + '.')
              }}
            >
              <Trash2 /> {u.active ? 'Remove' : 'Revoke'}
            </button>
          )}
        </div>
      ))}
    </Modal>
  )
}
