import { PANEL_CLASS } from '#/components/ui/card'
import { cn } from '#/lib/cn'

type SwitchProps = {
  readonly id?: string
  readonly title: string
  readonly description: string
  readonly checked: boolean
  readonly onChange: (checked: boolean) => void
}

/** Labelled on/off switch row (`.sw`). */
export const Switch = ({
  id,
  title,
  description,
  checked,
  onChange,
}: SwitchProps) => (
  <label
    className={cn(
      PANEL_CLASS,
      'mt-3.5 flex cursor-pointer items-center justify-between gap-3.5 px-4 py-3.5 first-of-type:mt-1',
    )}
  >
    <span>
      <b className="block font-semibold">{title}</b>
      <small className="block text-[13px] text-mu">{description}</small>
    </span>
    <input
      id={id}
      type="checkbox"
      role="switch"
      checked={checked}
      onChange={(e) => onChange(e.currentTarget.checked)}
      className="relative m-0 h-7 w-12 flex-none cursor-pointer appearance-none rounded-full bg-ln2 [transition:.2s] after:absolute after:top-[3px] after:left-[3px] after:size-[22px] after:rounded-full after:bg-white after:[transition:.2s] after:content-[''] checked:bg-ac checked:after:left-[23px]"
    />
  </label>
)
