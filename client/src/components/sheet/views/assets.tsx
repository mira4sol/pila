import { AssetList } from '#/components/assets/asset-list'
import { Card } from '#/components/ui/card'
import { Lead } from '#/components/ui/typography'
import { useTotalBalance } from '#/hooks/use-total-balance'
import { hasAnyAsset } from '#/lib/assets'
import { useWalletStore } from '#/stores/wallet-store'

export const AssetsView = () => {
  const hasAssets = useWalletStore((s) => hasAnyAsset(s.balances))
  const total = useTotalBalance()
  if (!hasAssets) return <AssetList />
  return (
    <>
      <Lead>Total {total}</Lead>
      <Card className="p-1.5">
        <AssetList />
      </Card>
    </>
  )
}
