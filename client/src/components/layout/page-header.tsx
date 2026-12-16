import { cn } from '#/lib/cn'

type PageHeaderProps = {
  readonly title: string
  readonly subtitle: string
  readonly className?: string
}

/** Page title block (`.top`). */
export const PageHeader = ({ title, subtitle, className }: PageHeaderProps) => (
  <header
    className={cn(
      'mb-[22px] flex flex-wrap items-end justify-between gap-3 max-dt:mt-[18px] max-dt:mb-4',
      className,
    )}
  >
    <div>
      <h1>{title}</h1>
      <p className="mt-2 text-mu">{subtitle}</p>
    </div>
  </header>
)
