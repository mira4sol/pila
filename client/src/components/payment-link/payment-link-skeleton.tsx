import { LoadingLabel, Skeleton } from '#/components/ui/skeleton'

/** Mirrors the split checkout card while GET /v1/payment-links/:shortId is in flight. */
export const PaymentLinkSkeleton = () => (
  <div className="overflow-hidden rounded-[28px] border border-ln bg-s1 shadow-[0_32px_100px_rgba(0,0,0,.55)]">
    <LoadingLabel>Loading payment details…</LoadingLabel>
    <div className="grid dt:grid-cols-[minmax(0,1fr)_minmax(0,1.02fr)]">
      {/* Left summary column */}
      <div className="flex flex-col justify-between p-6 dt:p-9">
        <div>
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-7 w-32 rounded-full" />
            <Skeleton className="h-7 w-28 rounded-full" />
          </div>

          <div className="mt-7">
            <Skeleton className="h-3.5 w-20" />
            <div className="mt-3 flex items-center gap-3.5">
              <Skeleton className="size-12 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-10 w-48" />
                <Skeleton className="h-4 w-28" />
              </div>
            </div>
          </div>

          <div className="mt-7 space-y-3 rounded-2xl border border-ln bg-s2/50 p-4">
            <div className="flex items-center justify-between">
              <Skeleton className="h-3.5 w-16" />
              <Skeleton className="h-3.5 w-32" />
            </div>
            <div className="flex items-center justify-between border-t border-ln pt-3">
              <Skeleton className="h-3.5 w-14" />
              <Skeleton className="h-3.5 w-28" />
            </div>
            <div className="flex items-center justify-between border-t border-ln pt-3">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-3.5 w-24" />
            </div>
          </div>
        </div>

        <div className="mt-7 space-y-2.5">
          <Skeleton className="h-[54px] w-full rounded-full" />
          <Skeleton className="mx-auto h-3.5 w-56" />
        </div>
      </div>

      {/* Right Fiber QR & invoice column */}
      <div className="border-t border-ln bg-s2/65 p-6 dt:border-t-0 dt:border-l dt:p-9">
        <div className="space-y-1.5 text-center">
          <Skeleton className="mx-auto h-5 w-44" />
          <Skeleton className="mx-auto h-3.5 w-56" />
        </div>

        <div className="my-6 flex justify-center">
          <Skeleton className="size-[228px] rounded-[24px]" />
        </div>

        <div className="space-y-2">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-[54px] w-full rounded-[14px]" />
        </div>

        <Skeleton className="mt-5 h-11 w-full rounded-xl" />
      </div>
    </div>
  </div>
)
