import type { ReactNode } from 'react'

type AuthHeadingProps = {
  readonly title: string
  readonly subtitle: ReactNode
}

export const AuthHeading = ({ title, subtitle }: AuthHeadingProps) => (
  <div className="mb-7">
    <h1 className="text-[30px] leading-[1.15] tracking-[-.03em] dt:text-[36px]">
      {title}
    </h1>
    <p className="mt-2.5 text-[15px] leading-normal text-mu">{subtitle}</p>
  </div>
)
