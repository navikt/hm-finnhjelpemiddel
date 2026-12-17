'use client'
import { ProductCardWorksWith } from '@/app/produkt/[id]/ProductCardWorksWith'

import { useEffect, useMemo, useState } from 'react'

import useSWRImmutable from 'swr/immutable'

import { ChevronDownIcon } from '@navikt/aksel-icons'
import { BodyShort, Button, Chips, ExpansionCard, HGrid, VStack } from '@navikt/ds-react'

import { FetchSeriesResponse, fetchWorkWithProducts } from '@/utils/api-util'
import { Product } from '@/utils/product-util'
import { logUmamiClickButton, logUmamiFilterChangeEvent } from '@/utils/umami'

import styles from './WorksWith.module.scss'

type Props = {
  worksWithSeriesIds?: string[]
}
const WORKS_WITH_CONFIG = {
  productsPerPage: 5,
}

export const WorksWith = ({ worksWithSeriesIds }: Props) => {
  const { data } = useSWRImmutable<FetchSeriesResponse>(worksWithSeriesIds, fetchWorkWithProducts)
  const worksWithProducts = data?.products
  return (
    worksWithProducts &&
    worksWithProducts.length > 0 && (
      <ExpansionCard aria-label="Virker sammen med">
        <ExpansionCard.Header>
          <ExpansionCard.Title>
            Virker sammen med
          </ExpansionCard.Title>
        </ExpansionCard.Header>
        <ExpansionCard.Content>
          <VStack gap={'space-16'}>
            <BodyShort size="small">
              Hjelpemiddelet virker sammen med disse opplistede hjelpemidlene som leverandører og fageksperter har satt
              sammen.
            </BodyShort>
            <BodyShort size="small">
              Man trenger ikke å velge alle hjelpemidler fra lista. Det kan være flere alternativer av samme type, der
              man kun trenger å velge én.
            </BodyShort>
            <WorksWithSection products={worksWithProducts} />
          </VStack>
        </ExpansionCard.Content>
      </ExpansionCard>
    )
  )
}

const ComponentTypeFilter = ({
  componentTypes,
  selectedTypes,
  onToggle,
}: {
  componentTypes: string[]
  selectedTypes: string[]
  onToggle: (type: string) => void
}) => {
  if (componentTypes.length <= 1) {
    return null
  }

  return (
    <VStack gap={'space-8'}>
      <BodyShort size="small" as="label">
        Filter
      </BodyShort>
      <Chips size={'small'} aria-label="Filter på komponenttyper" className={styles.chips}>
        {componentTypes.map((type) => (
          <Chips.Toggle key={type} selected={selectedTypes.includes(type)} onClick={() => onToggle(type)}>
            {type}
          </Chips.Toggle>
        ))}
      </Chips>
    </VStack>
  )
}

const WorksWithSection = ({ products }: { products: Product[] }) => {
  const [selectedComponentTypes, setSelectedComponentTypes] = useState<string[]>([])
  const [displayCount, setDisplayCount] = useState(WORKS_WITH_CONFIG.productsPerPage)

  useEffect(() => {
    setDisplayCount(WORKS_WITH_CONFIG.productsPerPage)
  }, [selectedComponentTypes])

  const componentTypes = useMemo(() => {
    const types = products
      .flatMap((product) => product.variants.map((variant) => variant.techData?.Komponenttype?.value))
      .filter((type): type is string => type !== undefined && type !== '')

    return [...new Set(types)]
  }, [products])

  const filteredProducts = useMemo(() => {
    if (selectedComponentTypes.length === 0) {
      return products
    }

    return products.filter((product) =>
      product.variants.some((variant) => {
        const variantType = variant.techData?.Komponenttype?.value
        return variantType && selectedComponentTypes.includes(variantType)
      })
    )
  }, [products, selectedComponentTypes])

  const displayedProducts = useMemo(() => {
    return filteredProducts.slice(0, displayCount)
  }, [filteredProducts, displayCount])

  const hasMoreProducts = displayCount < filteredProducts.length

  const handleLoadMore = () => {
    setDisplayCount((prev) => prev + WORKS_WITH_CONFIG.productsPerPage)
    logUmamiClickButton('vis-flere-produkter', 'product-worksWith-loadMore', 'secondary')
  }

  const handleComponentTypeToggle = (type: string) => {
    setSelectedComponentTypes((prev) => (prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type]))
    logUmamiFilterChangeEvent('product-worksWith-filter', 'chips-componentType', type)
  }

  return (
    <VStack gap={'space-16'}>
      <ComponentTypeFilter
        componentTypes={componentTypes}
        selectedTypes={selectedComponentTypes}
        onToggle={handleComponentTypeToggle}
      />
      <HGrid gap={'space-16'} columns={3}> 
        {displayedProducts.map((workWithProduct: Product) => (
          <ProductCardWorksWith key={workWithProduct.id} product={workWithProduct} />
        ))}
      </HGrid>
      {filteredProducts.length === 0 && <p>Ingen produkter matcher valgt filter.</p>}
      {hasMoreProducts && (
        <Button
          variant="tertiary"
          size="medium"
          icon={<ChevronDownIcon aria-hidden />}
          iconPosition={'right'}
          onClick={handleLoadMore}
          className={styles.buttonLoadMore}
        >
          Vis flere
        </Button>
      )}
    </VStack>
  )
}
