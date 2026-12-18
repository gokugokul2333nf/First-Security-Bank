import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { CircleCheck, RefreshCw, RotateCcw, UserX } from 'lucide-react'
import { PasswordField, SelectField, TextField } from '../../components/Field.jsx'
import { useToast } from '../../components/Toast.jsx'
import { createCustomer, findCustomerById, getState, updateCustomer, useDb } from '../../lib/db.js'
import { fullName, todayISO } from '../../lib/format.js'
import { generateAccountNo, ROLES, STATUSES, validateCustomer } from '../../lib/validators.js'

function blankForm() {
  return {
    accountNo: generateAccountNo(getState().customers),
    firstName: '',
    lastName: '',
    address: '',
    email: '',
    contactNo: '',
    date: todayISO(),
    userName: '',
    password: '',
    confirmPassword: '',
    role: 'User',
    status: 'Active',
    openingDeposit: '',
  }
}

function formFrom(c) {
  return {
    accountNo: c.accountNo,
    firstName: c.firstName,
    lastName: c.lastName,
    address: c.address,
    email: c.email,
    contactNo: c.contactNo,
    date: c.date,
    userName: c.userName,
    password: '',
    confirmPassword: '',
    role: c.role,
    status: c.status,
    openingDeposit: '',
  }
}

export default function CustomerForm() {
  const { id } = useParams()
  const db = useDb()
  const customer = useMemo(() => (id ? findCustomerById(id, db) : null), [id, db])

  if (id && !customer) {
    return (
      <div className="card">
        <div className="empty">
          <UserX />
          <strong>Customer not found</strong>
          <span>This customer may have been deleted.</span>
          <Link className="btn btn-sm" to="/admin/customers">
            Back to customer list
          </Link>
        </div>
      </div>
    )
  }
  // Keyed so switching between customers (or to "new") resets the form state.
  return <CustomerFormInner key={id ?? 'new'} customer={customer} />
}

function CustomerFormInner({ customer }) {
  const isEdit = Boolean(customer)
  const navigate = useNavigate()
  const toast = useToast()
  const [initial] = useState(() => (customer ? formFrom(customer) : blankForm()))
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState({})

  const set = (k) => (e) => {
    const value = e.target.value
    setForm((f) => ({ ...f, [k]: value }))
    if (errors[k]) setErrors((er) => ({ ...er, [k]: undefined }))
  }

  const digitsOnly = (k, max) => (e) => {
    const value = e.target.value.replace(/\D/g, '').slice(0, max)
    setForm((f) => ({ ...f, [k]: value }))
    if (errors[k]) setErrors((er) => ({ ...er, [k]: undefined }))
  }

  const submit = (e) => {
    e.preventDefault()
    const errs = validateCustomer(form, { customers: getState().customers, editingId: customer?.id })
    setErrors(errs)
    if (Object.keys(errs).length) {
      toast.error('Please fix the highlighted fields.')
      const first = document.querySelector('.field.has-error input, .field.has-error textarea, .field.has-error select')
      first?.focus()
      return
    }
    if (isEdit) {
      updateCustomer(customer.id, form)
      toast.success(`${form.firstName}’s details were updated.`)
    } else {
      const c = createCustomer(form)
      toast.success(`${fullName(c)} registered with account ${c.accountNo}.`)
    }
    navigate('/admin/customers')
  }

  const reset = () => {
    setForm(initial)
    setErrors({})
  }

  return (
    <form className="card" onSubmit={submit} noValidate>
      <div className="card-head">
        <div>
          <h2>{isEdit ? `Update ${fullName(customer)}` : 'New customer registration'}</h2>
          <p className="muted small">
            {isEdit ? 'Leave the password fields empty to keep the current password.' : 'Fields marked * are required.'}
          </p>
        </div>
      </div>

      <div className="card-body form-sections">
        <fieldset className="form-section">
          <legend>Account</legend>
          <div className="form-grid">
            <div className="field-with-action">
              <TextField
                label="Account no"
                required
                value={form.accountNo}
                onChange={digitsOnly('accountNo', 18)}
                error={errors.accountNo}
                readOnly={isEdit}
                inputMode="numeric"
                hint={isEdit ? 'Account numbers cannot be changed.' : 'Auto-generated. You can edit it.'}
                className="mono-input"
              />
              {!isEdit && (
                <button
                  type="button"
                  className="icon-btn"
                  title="Generate another number"
                  aria-label="Generate another account number"
                  onClick={() => {
                    setForm((f) => ({ ...f, accountNo: generateAccountNo(getState().customers) }))
                    setErrors((er) => ({ ...er, accountNo: undefined }))
                  }}
                >
                  <RefreshCw />
                </button>
              )}
            </div>
            <TextField label="Date" type="date" required value={form.date} onChange={set('date')} error={errors.date} />
            <SelectField label="Role" required value={form.role} onChange={set('role')} options={ROLES} error={errors.role} />
            <SelectField label="Status" required value={form.status} onChange={set('status')} options={STATUSES} error={errors.status} />
            {!isEdit && (
              <TextField
                label="Opening deposit (₹)"
                value={form.openingDeposit}
                onChange={set('openingDeposit')}
                error={errors.openingDeposit}
                inputMode="decimal"
                placeholder="0.00"
                hint="Optional. Credited as the first transaction."
              />
            )}
          </div>
        </fieldset>

        <fieldset className="form-section">
          <legend>Personal details</legend>
          <div className="form-grid">
            <TextField label="First name" required value={form.firstName} onChange={set('firstName')} error={errors.firstName} autoComplete="off" maxLength={30} />
            <TextField label="Last name" required value={form.lastName} onChange={set('lastName')} error={errors.lastName} autoComplete="off" maxLength={50} />
            <TextField label="E-mail id" type="email" required value={form.email} onChange={set('email')} error={errors.email} autoComplete="off" />
            <TextField
              label="Contact no"
              required
              value={form.contactNo}
              onChange={digitsOnly('contactNo', 10)}
              error={errors.contactNo}
              inputMode="numeric"
              placeholder="10-digit mobile"
            />
            <TextField
              as="textarea"
              label="Address"
              required
              value={form.address}
              onChange={set('address')}
              error={errors.address}
              className="span-2"
              rows={3}
              maxLength={160}
            />
          </div>
        </fieldset>

        <fieldset className="form-section">
          <legend>Login</legend>
          <div className="form-grid">
            <TextField label="User name" required value={form.userName} onChange={set('userName')} error={errors.userName} autoComplete="off" maxLength={30} />
            <div className="span-2-spacer" />
            <PasswordField
              label={isEdit ? 'New password' : 'Password'}
              required={!isEdit}
              value={form.password}
              onChange={set('password')}
              error={errors.password}
              autoComplete="new-password"
              hint="6–20 characters"
            />
            <PasswordField
              label="Confirm password"
              required={!isEdit}
              value={form.confirmPassword}
              onChange={set('confirmPassword')}
              error={errors.confirmPassword}
              autoComplete="new-password"
            />
          </div>
        </fieldset>
      </div>

      <div className="form-actions">
        <Link to="/admin/customers" className="btn btn-ghost">
          Cancel
        </Link>
        <button type="button" className="btn btn-ghost" onClick={reset}>
          <RotateCcw /> Reset
        </button>
        <button type="submit" className="btn">
          <CircleCheck /> {isEdit ? 'Save changes' : 'Submit'}
        </button>
      </div>
    </form>
  )
}
