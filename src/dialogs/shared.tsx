import {useId} from 'react'
import type {InputHTMLAttributes, ReactNode} from 'react'
import {api} from '../lib/api'
import type {Dialog} from '../types'
export type Issues = Record<string, string>
type Result = {id?: number}
export type Mutation = (method: 'POST' | 'PUT' | 'DELETE', path: string, payload?: object,
  next?: Dialog | ((result: Result) => Dialog)) => Promise<void>
export interface ActionProps {
  busy: boolean
  issues: Issues
  fail: (issues: Issues) => void
  mutate: Mutation
  navigate: (dialog: Dialog) => void
}
export type Deletion = {path: string; title: string; description: string; next: Dialog}
type FieldProps = {id: string; name: string; 'aria-invalid'?: true; 'aria-describedby'?: string}
export function Field({name, label, issues, children}: {
  name: string; label: string; issues: Issues; children: (props: FieldProps) => ReactNode
}) {
  const id = useId()
  const issue = issues[name]
  return <div className="modalField">
    <label htmlFor={id}>{label}</label>
    {children({id, name, 'aria-invalid': issue ? true : undefined, 'aria-describedby': issue ? `${id}-error` : undefined})}
    {issue && <small id={`${id}-error`} className="modalFieldError">{issue}</small>}
  </div>
}
export function TextField({label, name, issues, focus, ...input}: InputHTMLAttributes<HTMLInputElement> & {
  label: string; name: string; issues: Issues; focus?: boolean
}) {
  return <Field name={name} label={label} issues={issues}>{props =>
    <input {...input} {...props} data-modal-focus={focus || undefined}/>
  }</Field>
}
export function FormActions({busy, cancel, cancelLabel = '취소', submit, remove}: {
  busy: boolean; cancel: () => void; cancelLabel?: string; submit: string; remove?: {label: string; run: () => void}
}) {
  return <div className="modalActions">
    {remove && <button className="modalButton modalRemove" type="button" onClick={remove.run} data-modal-delete>{remove.label}</button>}
    <button className="modalButton" type="button" onClick={cancel}>{cancelLabel}</button>
    <button className="modalButton modalPrimary" type="submit">{busy ? '저장 중…' : submit}</button>
  </div>
}
export function formValues(form: HTMLFormElement) {
  const values = new FormData(form)
  return (name: string) => String(values.get(name) ?? '')
}
export function controlIssues(form: HTMLFormElement): Issues {
  const issues: Issues = {}
  for (const field of Array.from(form.elements)) {
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement)) continue
    const v = field.validity
    if (!field.name || v.valid) continue
    issues[field.name] = v.badInput || v.stepMismatch ? 'Enter a valid value.'
      : v.valueMissing ? 'This field is required.'
      : v.rangeUnderflow || v.rangeOverflow ? 'Value is outside the allowed range.'
      : v.typeMismatch ? 'Enter a valid value.'
      : v.tooShort || v.tooLong ? 'Check the value length.'
      : 'Check this value and try again.'
  }
  return issues
}
export class RequestProblem extends Error {
  constructor(readonly issues: Issues) { super(issues._form || '입력값을 다시 확인해 주세요.') }
}
export async function sendChange(method: string, path: string, payload?: object): Promise<Result> {
  const response = await api(path, {
    method,
    ...(payload ? {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)} : {}),
  })
  const result = await response.json().catch(() => null)
  if (response.ok && result && typeof result === 'object' && !Array.isArray(result)) return result
  const detail = result?.detail
  if (typeof detail === 'string') throw new RequestProblem({_form: detail})
  if (Array.isArray(detail)) {
    const issues: Issues = {}
    for (const item of detail) {
      const name = typeof item?.loc?.[1] === 'string' ? item.loc[1] : '_form'
      const msg = typeof item?.msg === 'string' ? item.msg.replace(/^Value error, /, '') : ''
      issues[name] = /[가-힣]/.test(msg) ? msg : '입력값을 다시 확인해 주세요.'
    }
    if (Object.keys(issues).length) {
      if (!issues._form) issues._form = '저장하지 못했어요. 입력 항목을 확인해 주세요.'
      throw new RequestProblem(issues)
    }
  }
  throw new RequestProblem({_form: '요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.'})
}
