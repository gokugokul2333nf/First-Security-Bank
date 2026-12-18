import { useId, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'

/** Label + control + error/hint. Pass the control as children, or use the helpers below. */
export function Field({ label, error, hint, required, children, className = '', htmlFor }) {
  return (
    <div className={`field${error ? ' has-error' : ''} ${className}`}>
      {label && (
        <label htmlFor={htmlFor}>
          {label}
          {required && <span className="req" aria-hidden="true">*</span>}
        </label>
      )}
      {children}
      {error ? <span className="field-error" role="alert">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  )
}

export function TextField({ label, error, hint, required, className, as = 'input', ...props }) {
  const id = useId()
  const Tag = as
  return (
    <Field label={label} error={error} hint={hint} required={required} className={className} htmlFor={id}>
      <Tag id={id} className={as === 'textarea' ? 'textarea' : 'input'} aria-invalid={Boolean(error)} {...props} />
    </Field>
  )
}

export function SelectField({ label, error, required, options, className, ...props }) {
  const id = useId()
  return (
    <Field label={label} error={error} required={required} className={className} htmlFor={id}>
      <select id={id} className="select" aria-invalid={Boolean(error)} {...props}>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </Field>
  )
}

export function PasswordField({ label, error, hint, required, className, ...props }) {
  const id = useId()
  const [show, setShow] = useState(false)
  return (
    <Field label={label} error={error} hint={hint} required={required} className={className} htmlFor={id}>
      <div className="input-wrap">
        <input id={id} className="input" type={show ? 'text' : 'password'} aria-invalid={Boolean(error)} {...props} />
        <button
          type="button"
          className="icon-btn"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? 'Hide password' : 'Show password'}
          tabIndex={-1}
        >
          {show ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </Field>
  )
}
