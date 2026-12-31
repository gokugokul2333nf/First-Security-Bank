import { useState } from 'react'
import Modal from '../../components/Modal.jsx'
import { PasswordField } from '../../components/Field.jsx'
import { useToast } from '../../components/Toast.jsx'
import { PASSWORD_RULE } from '../../lib/db.js'
import { changePassword } from '../../lib/sync.js'

/** Lets a customer replace the password the admin set at registration. */
export default function ChangePassword({ userId, onClose }) {
  const toast = useToast()
  const [form, setForm] = useState({ current: '', next: '', confirm: '' })
  const [errors, setErrors] = useState({})

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }))
    setErrors((er) => ({ ...er, [key]: undefined }))
  }

  const onSubmit = async (e) => {
    e.preventDefault()
    const er = {}
    if (!form.current) er.current = 'Enter your current password.'
    if (!PASSWORD_RULE.test(form.next)) er.next = 'Use 6 to 20 characters.'
    if (form.confirm !== form.next) er.confirm = 'Passwords do not match.'
    if (Object.keys(er).length) {
      setErrors(er)
      return
    }
    const res = await changePassword(userId, form.current, form.next)
    if (!res.ok) {
      setErrors({ [res.field]: res.error })
      return
    }
    toast.success('Password changed. Use the new password next time you sign in.')
    onClose()
  }

  return (
    <Modal
      title="Change password"
      subtitle="Replace the password given at account opening."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" form="change-password-form">
            Update password
          </button>
        </>
      }
    >
      <form id="change-password-form" className="stack-sm" onSubmit={onSubmit} noValidate>
        <PasswordField label="Current password" required value={form.current} onChange={set('current')} error={errors.current} autoComplete="current-password" maxLength={20} />
        <PasswordField
          label="New password"
          required
          value={form.next}
          onChange={set('next')}
          error={errors.next}
          hint="6 to 20 characters, different from the current one."
          autoComplete="new-password"
          maxLength={20}
        />
        <PasswordField label="Confirm new password" required value={form.confirm} onChange={set('confirm')} error={errors.confirm} autoComplete="new-password" maxLength={20} />
      </form>
    </Modal>
  )
}
