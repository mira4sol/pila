import { AssetList } from '#/components/assets/asset-list'
import { Card } from '#/components/ui/card'
import { Lead } from '#/components/ui/typography'
import { useBalances } from '#/hooks/use-balances'
import { useTotalBalance } from '#/hooks/use-total-balance'
import { hasAnyAsset } from '#/lib/assets'

export const AssetsView = () => {
  const { balances } = useBalances()
  const total = useTotalBalance()
  if (!balances || !total || !hasAnyAsset(balances)) return <AssetList />
  return (
    <>
      <Lead>Total {total}</Lead>
      <Card className="p-1.5">
        <AssetList />
      </Card>
    </>
  )
}
