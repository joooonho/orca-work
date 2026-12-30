import React from 'react'
import { REPO_COLORS } from '../../../../shared/constants'
import { ColorPicker } from '@/components/ui/color-picker'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'

/** Same palette, swatch look, and 2D custom picker as the repository color picker. */
export function WorkColorSwatches({
  value,
  disabled,
  onChange
}: {
  value: string
  disabled: boolean
  onChange: (color: string) => void
}): React.JSX.Element {
  const isPreset = REPO_COLORS.some((color) => color === value)
  return (
    <div className="flex flex-wrap items-center gap-2" role="radiogroup">
      {REPO_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          disabled={disabled}
          data-work-color={color}
          onClick={() => onChange(color)}
          aria-label={translate(
            'auto.components.sidebar.WorkColorSwatches.use',
            'Use {{value0}} as the Work color',
            { value0: color }
          )}
          aria-checked={value === color}
          className={cn(
            'size-6 rounded-[4px] outline-none transition-all focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50',
            value === color
              ? 'ring-2 ring-foreground ring-offset-2 ring-offset-background'
              : 'hover:ring-1 hover:ring-muted-foreground hover:ring-offset-2 hover:ring-offset-background'
          )}
          style={{ backgroundColor: color }}
        />
      ))}
      <ColorPicker
        value={value}
        onChange={onChange}
        selected={!isPreset && value.length > 0}
        triggerLabel={translate(
          'auto.components.sidebar.WorkColorSwatches.customTrigger',
          'Custom'
        )}
        showHexInTrigger={!isPreset && value.length > 0}
        className="h-6 px-2"
        label={
          isPreset || value.length === 0
            ? translate(
                'auto.components.sidebar.WorkColorSwatches.custom',
                'Choose a custom Work color'
              )
            : translate(
                'auto.components.sidebar.WorkColorSwatches.customValue',
                'Custom Work color {{value0}}',
                { value0: value }
              )
        }
      />
    </div>
  )
}
