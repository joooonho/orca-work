import React, { useId, useState } from 'react'
import { CheckCircle2, Loader2, Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useMountedRef } from '@/hooks/useMountedRef'
import { translate } from '@/i18n/i18n'
import type { IntakeConnectorCallFailure } from '../../../../shared/intake-hub-types'
import { describeConnectorFailure, describeIntakeError } from './intake-error-copy'

type LoginResult =
  | { kind: 'idle' }
  | { kind: 'success'; account: string }
  | { kind: 'error'; message: string }

/** The connector's own sentence says what to do next: captcha, two-step login, a login elsewhere. */
function describeLoginFailure(failure: IntakeConnectorCallFailure, password: string): string {
  // Why: the sentence quotes the portal's answer, so never trust it to leave the typed secret out.
  const leaksPassword = failure.message.includes(password)
  if (failure.reason !== 'auth-required') {
    return leaksPassword ? describeIntakeError(null) : describeConnectorFailure(failure)
  }
  return leaksPassword || !failure.message.trim()
    ? translate(
        'auto.components.intake.IntakeLoginDialog.rejected',
        'The portal rejected the ID or password.'
      )
    : failure.message.trim()
}

/** Portal login; the password lives only in this component's state and is dropped after each submit. */
export function IntakeLoginDialog({
  open,
  onOpenChange,
  onLoggedIn
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onLoggedIn: () => void
}): React.JSX.Element {
  const mountedRef = useMountedRef()
  const usernameId = useId()
  const passwordId = useId()
  const resultId = useId()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<LoginResult>({ kind: 'idle' })

  const reset = (): void => {
    setUsername('')
    setPassword('')
    setResult({ kind: 'idle' })
  }

  const handleOpenChange = (next: boolean): void => {
    if (submitting) {
      return
    }
    if (!next) {
      reset()
    }
    onOpenChange(next)
  }

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (submitting || !username || !password) {
      return
    }
    const credentials = { username, password }
    // Why: a retry must be typed again, so the secret never outlives the request.
    setPassword('')
    setSubmitting(true)
    setResult({ kind: 'idle' })
    try {
      const outcome = await window.api.intake.login(credentials)
      if (!mountedRef.current) {
        return
      }
      if (outcome.ok) {
        setResult({ kind: 'success', account: outcome.account })
        onLoggedIn()
      } else {
        setResult({ kind: 'error', message: describeLoginFailure(outcome, credentials.password) })
      }
    } catch (error) {
      if (mountedRef.current) {
        setResult({ kind: 'error', message: describeIntakeError(error) })
      }
    } finally {
      if (mountedRef.current) {
        setSubmitting(false)
      }
    }
  }

  const failed = result.kind === 'error'
  const succeeded = result.kind === 'success'

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="intake-login-dialog">
        <DialogHeader>
          <DialogTitle>
            {translate('auto.components.intake.IntakeLoginDialog.title', 'Log in to the portal')}
          </DialogTitle>
          <DialogDescription>
            {translate(
              'auto.components.intake.IntakeLoginDialog.description',
              'The connector signs in to the portal that serves both Messenger and Mail.'
            )}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(event) => void submit(event)}>
          <div className="space-y-1">
            <Label htmlFor={usernameId} className="text-xs">
              {translate('auto.components.intake.IntakeLoginDialog.username', 'ID')}
            </Label>
            <Input
              id={usernameId}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={username}
              disabled={submitting}
              onChange={(event) => setUsername(event.target.value)}
              className="h-8 text-sm"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={passwordId} className="text-xs">
              {translate('auto.components.intake.IntakeLoginDialog.password', 'Password')}
            </Label>
            <Input
              id={passwordId}
              type="password"
              autoComplete="off"
              value={password}
              disabled={submitting}
              aria-invalid={failed}
              aria-describedby={failed ? resultId : undefined}
              onChange={(event) => setPassword(event.target.value)}
              className="h-8 text-sm"
            />
          </div>
          {result.kind === 'error' ? (
            <p
              id={resultId}
              className="scrollbar-sleek max-h-40 overflow-y-auto whitespace-pre-wrap text-xs text-destructive [overflow-wrap:anywhere]"
              role="alert"
            >
              {result.message}
            </p>
          ) : succeeded ? (
            <p className="flex items-center gap-1.5 text-xs text-status-success" role="status">
              <CheckCircle2 className="size-3.5 shrink-0" />
              {translate(
                'auto.components.intake.IntakeLoginDialog.success',
                'Logged in as {{account}}.',
                {
                  account: result.account
                }
              )}
            </p>
          ) : null}
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Lock className="size-3 shrink-0" />
            {translate(
              'auto.components.intake.IntakeLoginDialog.storage',
              'Orca passes the ID and password to the connector and keeps neither.'
            )}
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={submitting}
              onClick={() => handleOpenChange(false)}
              data-testid="intake-login-close"
            >
              {succeeded
                ? translate('auto.components.intake.IntakeLoginDialog.done', 'Close')
                : translate('auto.components.intake.IntakeLoginDialog.cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={submitting || !username || !password}>
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {translate('auto.components.intake.IntakeLoginDialog.submitting', 'Logging in…')}
                </>
              ) : (
                translate('auto.components.intake.IntakeLoginDialog.submit', 'Log in')
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
