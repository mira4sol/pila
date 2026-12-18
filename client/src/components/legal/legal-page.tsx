import { useEffect } from 'react'
import { Link } from '@tanstack/react-router'
import { PilaMark } from '#/components/brand/pila-mark'
import { Icon } from '#/components/ui/icon'
import { isNativePlatform } from '#/lib/nearby/native-bridge'
import { isSignedIn } from '#/stores/session-store'

export type LegalSection = {
  readonly title: string
  readonly paragraphs?: readonly string[]
  readonly bullets?: readonly {
    readonly label?: string
    readonly text: string
  }[]
}

type LegalPageProps = {
  readonly active: 'terms' | 'privacy'
  readonly title: string
  readonly subtitle: string
  readonly updated: string
  readonly sections: readonly LegalSection[]
}

export const LegalPage = ({
  active,
  title,
  subtitle,
  updated,
  sections,
}: LegalPageProps) => {
  const signedIn = isSignedIn()
  const native = isNativePlatform()
  const homeTo = native ? (signedIn ? '/app' : '/login') : '/'
  const backLabel = native
    ? signedIn
      ? 'Back to wallet'
      : 'Back to log in'
    : 'Back to Pila'

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [active])

  return (
    <div className="min-h-dvh bg-bg text-tx">
      <title>{`${title} · Pila`}</title>

      <header className="sticky top-0 z-20 border-b border-ln bg-[rgba(10,11,13,.88)] backdrop-blur-md">
        <div className="mx-auto flex max-w-[780px] items-center justify-between gap-4 px-5 py-4">
          <Link
            to={homeTo}
            className="flex items-center gap-2.5 text-[18px] font-bold tracking-[-.02em] text-tx no-underline"
          >
            <PilaMark className="size-7" />
            <span>Pila</span>
          </Link>

          <nav
            aria-label="Legal navigation"
            className="flex items-center gap-4 text-[14px] font-semibold"
          >
            <Link
              to="/terms"
              className={
                active === 'terms'
                  ? 'text-ac no-underline'
                  : 'text-mu no-underline hover:text-tx'
              }
            >
              Terms
            </Link>
            <Link
              to="/privacy"
              className={
                active === 'privacy'
                  ? 'text-ac no-underline'
                  : 'text-mu no-underline hover:text-tx'
              }
            >
              Privacy
            </Link>
            <Link
              to={signedIn ? '/app' : '/login'}
              className="rounded-full border border-ln2 bg-s2 px-3.5 py-1.5 text-[13px] font-semibold text-tx no-underline hover:bg-s3"
            >
              {signedIn ? 'Open wallet' : 'Log in'}
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[780px] px-5 pt-10 pb-20">
        <Link
          to={homeTo}
          className="mb-6 inline-flex items-center gap-1.5 text-[14px] font-semibold text-mu no-underline hover:text-tx"
        >
          <Icon name="back" className="size-4" />
          {backLabel}
        </Link>

        <div className="border-b border-ln pb-7">
          <h1>{title}</h1>
          <p className="mt-3 text-[16px] leading-relaxed text-mu">{subtitle}</p>
          <p className="mt-3 text-[13px] text-mu2">Last updated: {updated}</p>
        </div>

        <div className="mt-8 space-y-8">
          {sections.map((section, index) => (
            <section key={section.title} className="space-y-3">
              <h2 className="text-[18px] font-bold tracking-[-.01em] text-tx">
                {index + 1}. {section.title}
              </h2>
              {section.paragraphs?.map((paragraph) => (
                <p
                  key={paragraph}
                  className="text-[15px] leading-[1.7] text-[#c7c9d1]"
                >
                  {paragraph}
                </p>
              ))}
              {section.bullets ? (
                <ul className="m-0 list-disc space-y-2 pl-5 text-[15px] leading-[1.7] text-[#c7c9d1]">
                  {section.bullets.map((item) => (
                    <li key={item.text}>
                      {item.label ? (
                        <>
                          <strong className="font-semibold text-tx">
                            {item.label}:
                          </strong>{' '}
                        </>
                      ) : null}
                      {item.text}
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </div>

        <footer className="mt-14 flex flex-wrap items-center justify-between gap-4 border-t border-ln pt-6 text-[14px] text-mu">
          <div className="flex flex-wrap items-center gap-5">
            <Link
              to={active === 'terms' ? '/privacy' : '/terms'}
              className="font-semibold text-tx no-underline hover:text-ac"
            >
              {active === 'terms' ? 'Privacy Policy' : 'Terms and Conditions'}
            </Link>
            <a
              href="mailto:team@pila.cash"
              className="text-mu no-underline hover:text-ac"
            >
              team@pila.cash
            </a>
          </div>
          <span>Pila (pila.cash)</span>
        </footer>
      </main>
    </div>
  )
}
