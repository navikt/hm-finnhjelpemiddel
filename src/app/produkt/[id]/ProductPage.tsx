import { OtherProductsOnPosts } from '@/app/produkt/[id]/OtherProductsOnPosts'
import { ProductInfo } from '@/app/produkt/[id]/productInfo/ProductInfo'
import { VariantTable } from '@/app/produkt/[id]/variantTable/VariantTable'

import { VStack } from '@navikt/ds-react'

import { fetchCompatibleProducts } from '@/utils/api-util'
import { Product } from '@/utils/product-util'
import { TechLabelDTO } from '@/utils/techlabel-util'

import CompareMenu from '@/components/layout/CompareMenu'
import { WorksWith } from './productInfo/WorksWith'

export const ProductPage = async ({
  product,
  hmsartnr,
  techLabels,
  techLabels22,
}: {
  product: Product
  hmsartnr?: string
  techLabels: TechLabelDTO[]
  techLabels22: TechLabelDTO[]
}) => {
  const compatibleWithProducts = await fetchCompatibleProducts(product.id)
  const worksWithSeriesIds = product.attributes.worksWith?.seriesIds

  return (
    <VStack
      gap={'space-56'}
      paddingBlock={'space-64'}
      marginInline={'auto'}
      marginBlock={'space-0'}
      maxWidth={'1200px'}
    >
      <ProductInfo product={product} hmsartnr={hmsartnr} compatibleWithProducts={compatibleWithProducts} />
      <WorksWith worksWithSeriesIds={worksWithSeriesIds} />
      <VariantTable product={product} techLabels={techLabels} techLabels22={techLabels22} />
      <VStack gap={'space-24'} style={{ gridArea: 'box2' }} paddingInline={'space-32'}>
        {product.agreements.length > 0 && <OtherProductsOnPosts product={product} />}
      </VStack>
      <CompareMenu />
    </VStack>
  )
}
