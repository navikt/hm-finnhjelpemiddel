import { Fetcher } from 'swr'

import { News, mapAllNews, mapNews } from '@/utils/news-util'
import { ServiceJob, mapServicejobs } from '@/utils/servicejob-util'
import { Supplier, mapSuppliers } from '@/utils/supplier-util'

import { Agreement, AgreementLabel, mapAgreement, mapAgreementLabels } from './agreement-util'
import {
  filterBeregnetBarn,
  filterBredde,
  filterCategory,
  filterDelkontrakt,
  filterFyllmateriale,
  filterLengde,
  filterLeverandor,
  filterMainProductsOnly,
  filterMaterialeTrekk,
  filterMinMax,
  filterProduktkategoriISO,
  filterRammeavtale,
  filterStatus,
  filterTotalvekt,
  filterVis,
  toMinMaxAggs,
} from './filter-util'
import {
  Product,
  ProductVariant,
  mapProductFromSeriesId,
  mapProductVariant,
  mapProductsFromAggregation,
  mapProductsFromCollapse,
  mapProductsVariants,
  mapProductsWithoutAggregationOnSeries,
} from './product-util'
import {
  AgreementDocResponse,
  AgreementInfoResponse,
  AgreementsSourceResponse,
  PostBucketResponse,
  ProductSourceResponse,
  SearchResponse,
} from './response-types'
import { SearchData } from './search-state-util'
import { TechLabelDTO } from './techlabel-util'

export const PAGE_SIZE = 24

//if HM_SEARCH_URL is undefined it means that we are on the client and we want to use relative url
const HM_SEARCH_URL = process.env.HM_SEARCH_URL || ''
const HM_GRUNNDATA_DB = process.env.HM_GRUNNDATA_DB || ''

// ISO categories that must always be excluded / filtered out (e.g. from autocomplete) and optionally from general search
export const EXCLUDED_ISO_CATEGORIES = ['09540601', '09540901', '09540301', '09541201']

export type Bucket = {
  key: number | string
  doc_count: number
  label?: string
}

export type FilterCategoryKeyServer =
  | 'lengdeCM'
  | 'breddeCM'
  | 'brukervektMinKG'
  | 'brukervektMaksKG'
  | 'totalVektKG'
  | 'fyllmateriale'
  | 'materialeTrekk'
  | 'beregnetBarn'
  | 'leverandor'
  | 'produktkategori'
  | 'rammeavtale'
  | 'delkontrakt'
  | 'setebreddeMinCM'
  | 'setebreddeMaksCM'
  | 'setedybdeMinCM'
  | 'setedybdeMaksCM'
  | 'setehoydeMinCM'
  | 'setehoydeMaksCM'

export type FilterCategoryKeyClient = 'vis' | 'status' | 'category'

type RawFilterData = {
  [key in FilterCategoryKeyServer]: {
    doc_count: number
    buckets?: Array<Bucket>
    values?: { sum_other_doc_count?: number; buckets?: Array<Bucket> }
    sum_other_doc_count?: number
    min: { value: number }
    max: { value: number }
  }
}

export type Filter = {
  values: Array<Bucket>
  total_doc_count?: number
  min?: number
  max?: number
}

export const initialFilters: Record<FilterCategoryKeyServer, { total_doc_count: number; values: Bucket[] }> = {
  lengdeCM: {
    total_doc_count: 0,
    values: [],
  },
  breddeCM: {
    total_doc_count: 0,
    values: [],
  },
  brukervektMinKG: {
    total_doc_count: 0,
    values: [],
  },
  brukervektMaksKG: {
    total_doc_count: 0,
    values: [],
  },
  totalVektKG: {
    total_doc_count: 0,
    values: [],
  },
  fyllmateriale: {
    total_doc_count: 0,
    values: [],
  },
  materialeTrekk: {
    total_doc_count: 0,
    values: [],
  },
  beregnetBarn: {
    total_doc_count: 0,
    values: [],
  },
  leverandor: {
    total_doc_count: 0,
    values: [],
  },
  produktkategori: {
    total_doc_count: 0,
    values: [],
  },
  rammeavtale: {
    total_doc_count: 0,
    values: [],
  },
  delkontrakt: {
    total_doc_count: 0,
    values: [],
  },
  setebreddeMinCM: {
    total_doc_count: 0,
    values: [],
  },
  setebreddeMaksCM: {
    total_doc_count: 0,
    values: [],
  },
  setedybdeMinCM: {
    total_doc_count: 0,
    values: [],
  },
  setedybdeMaksCM: {
    total_doc_count: 0,
    values: [],
  },
  setehoydeMinCM: {
    total_doc_count: 0,
    values: [],
  },
  setehoydeMaksCM: {
    total_doc_count: 0,
    values: [],
  },
}

export type FilterData = {
  [key in FilterCategoryKeyServer | FilterCategoryKeyClient]: Filter
}

type FetchProps = {
  from: number
  size: number
  searchData: SearchData
  iso22Enabled?: boolean
  dontCollapse?: boolean
  seriesId?: string
}

export type FetchProductsWithFilters = {
  products: Product[]
  filters: FilterData
}

export const makeSearchTermQuery = ({
  searchTerm,
  agreementId,
  seriesId,
  includeNegativeIsoCategories,
  iso22Enabled = false,
  isoCodePrefix,
}: {
  searchTerm: string
  agreementId?: string
  seriesId?: string
  includeNegativeIsoCategories?: boolean
  iso22Enabled?: boolean
  isoCodePrefix?: string
}) => {
  const isoCategoryField = iso22Enabled ? 'isoCategory22' : 'isoCategory'
  const commonBoosting = {
    negative: {
      bool: {
        must: {
          bool: {},
        },
      },
    },
    //Ganges med 1 betyr samme boost. Ganges med et mindre tall betyr lavere boost og kommer lenger ned. Om den settes til 0 forsvinner den helt fordi alt som ganges med 0 er 0
    negative_boost: 1,
  }

  const negativeBoostInactiveProducts = {
    negative: {
      match: {
        status: 'INACTIVE',
      },
    },
    //Ganges med 1 betyr samme boost. Ganges med et mindre tall betyr lavere boost og kommer lenger ned. Om den settes til 0 forsvinner den helt fordi alt som ganges med 0 er 0
    negative_boost: 0.4,
  }

  const negativeBoostSparePartsAndAccessories = {
    negative: {
      match: {
        main: false,
      },
    },
    //Ganges med 1 betyr samme boost. Ganges med et mindre tall betyr lavere boost og kommer lenger ned. Om den settes til 0 forsvinner den helt fordi alt som ganges med 0 er 0
    negative_boost: 0.2,
  }

  const negativeBoostNonAgreementProducts = {
    negative: {
      match: {
        hasAgreement: false,
      },
    },
    //Ganges med 1 betyr samme boost. Ganges med et mindre tall betyr lavere boost og kommer lenger ned. Om den settes til 0 forsvinner den helt fordi alt som ganges med 0 er 0
    negative_boost: 0.25,
  }

  const queryStringSearchTerm = removeReservedChars(searchTerm)

  //Seksualhjelpemidler filtreres ut i søk (moved to shared constant EXCLUDED_ISO_CATEGORIES)
  // const negativeIsoCategories = ['09540601', '09540901', '09540301']

  const bool = {
    should: [
      {
        boosting: {
          positive: {
            function_score: {
              query: {
                multi_match: {
                  query: searchTerm,
                  type: 'cross_fields',
                  fields: [
                    'isoCategoryTitle^2',
                    'isoCategoryText^0.5',
                    'title^0.5',
                    'attributes.text^0.1',
                    'keywords_bag^0.1',
                  ],
                  operator: 'and',
                  zero_terms_query: 'all',
                },
              },
              functions: [
                {
                  filter: { term: { main: true } },
                  weight: 5,
                },
              ],
              boost_mode: 'multiply',
              score_mode: 'sum',
            },
          },
          ...commonBoosting,
          ...negativeBoostInactiveProducts,
          ...negativeBoostSparePartsAndAccessories,
          ...negativeBoostNonAgreementProducts,
        },
      },
      {
        boosting: {
          positive: {
            query_string: {
              query: `*${queryStringSearchTerm}`,
              boost: '0.1',
            },
          },
          ...commonBoosting,
          ...negativeBoostInactiveProducts,
          ...negativeBoostSparePartsAndAccessories,
        },
      },
      {
        boosting: {
          positive: {
            query_string: {
              query: `${queryStringSearchTerm}*`,
              boost: '0.1',
            },
          },
          ...commonBoosting,
          ...negativeBoostInactiveProducts,
          ...negativeBoostSparePartsAndAccessories,
        },
      },
      ...(isoCodePrefix
        ? [
            {
              // Nøstet boosting fordi én boosting-spørring bare kan ha én negative-regel
              boosting: {
                positive: {
                  boosting: {
                    positive: {
                      prefix: { [isoCategoryField]: isoCodePrefix },
                    },
                    ...negativeBoostInactiveProducts,
                  },
                },
                ...negativeBoostSparePartsAndAccessories,
              },
            },
          ]
        : []),
    ],
  }

  const termAgreement = {
    'mainAgreements.id': {
      value: agreementId,
    },
  }

  const termSeriesId = {
    seriesId: seriesId,
  }

  const mustAlternatives = () => {
    let must: any[] = [{ bool: bool }]
    if (agreementId !== undefined) {
      must = must.concat([{ term: termAgreement }])
    }

    if (seriesId !== undefined) {
      must = must.concat([{ term: termSeriesId }])
    }

    return must
  }

  // Decide if we apply negative iso categories. Default: apply when NOT on agreement page
  const applyNegativeIsoCategories =
    includeNegativeIsoCategories !== undefined ? includeNegativeIsoCategories : !agreementId

  return {
    must: mustAlternatives(),
    ...(applyNegativeIsoCategories && {
      must_not: {
        bool: {
          should: EXCLUDED_ISO_CATEGORIES.map((isoCategory) => ({ match: { [isoCategoryField]: isoCategory } })),
        },
      },
    }),
  }
}

// Because of queryString in opensearch query: https://opensearch.org/docs/latest/query-dsl/full-text/query-string/#reserved-characters
const removeReservedChars = (searchTerm: string) => {
  const unescapables = /([<>\\])/g
  const queryStringReserved = /(\+|-|=|&&|\|\||!|\(|\)|\{|}|\[|]|\^|"|~|\*|\?|:|\/)/g
  return searchTerm.replaceAll(unescapables, '').replaceAll(queryStringReserved, '\\$&')
}

export const sortOptionsOpenSearch = {
  Delkontrakt_rangering: [{ 'agreements.postNr': 'asc' }, { 'agreements.rank': 'asc' }, { seriesId: 'desc' }],
  Best_soketreff: [{ _score: { order: 'desc' } }, { seriesId: 'desc' }],
  Rangering: [{ 'agreements.rank': 'asc' }, { seriesId: 'desc' }],
}

export type QueryObject = {
  from: number
  size: number
  track_scores: boolean
  sort: any[]
  query: {}
  collapse?: {}
  post_filter: {}
  aggs: {}
}

export const fetchProducts = ({
  from,
  size,
  searchData,
  iso22Enabled = false,
  dontCollapse = false,
  seriesId,
}: FetchProps): Promise<FetchProductsWithFilters> => {
  const { searchTerm, isoCode, sortOrder, filters } = searchData
  const sortOrderOpenSearch = sortOrder ? sortOptionsOpenSearch[sortOrder] : sortOptionsOpenSearch['Best_soketreff']
  // Seks siffer kan være HMS-nummer, leverandørens artikkelnummer eller nivå 3 ISO-kode
  const isoCodePrefix = /^\d{6}$/.test(searchTerm) ? searchTerm : undefined
  const isoCategoryField = iso22Enabled ? 'isoCategory22' : 'isoCategory'
  const searchTermQuery = makeSearchTermQuery({ searchTerm, seriesId, iso22Enabled, isoCodePrefix })

  const {
    setebreddeMinCM,
    setebreddeMaksCM,
    setedybdeMinCM,
    setedybdeMaksCM,
    setehoydeMinCM,
    setehoydeMaksCM,
    lengdeMaxCM,
    lengdeMinCM,
    breddeMinCM,
    breddeMaxCM,
    totalVektMinKG,
    totalVektMaxKG,
    brukervektMinKG,
    brukervektMaksKG,
    beregnetBarn,
    fyllmateriale,
    materialeTrekk,
    leverandor,
    produktkategori,
    rammeavtale,
    vis,
    status,
    categories,
  } = filters

  const filterKeyToAggsFilter: Record<Exclude<FilterCategoryKeyServer, 'delkontrakt'>, object | null> = {
    lengdeCM: filterLengde(lengdeMinCM, lengdeMaxCM),
    breddeCM: filterBredde(breddeMinCM, breddeMaxCM),
    totalVektKG: filterTotalvekt(totalVektMinKG, totalVektMaxKG),
    setebreddeMinCM: filterMinMax({ setebreddeMinCM }, { setebreddeMaksCM }),
    setebreddeMaksCM: filterMinMax({ setebreddeMinCM }, { setebreddeMaksCM }),
    setedybdeMinCM: filterMinMax({ setedybdeMinCM }, { setedybdeMaksCM }),
    setedybdeMaksCM: filterMinMax({ setedybdeMinCM }, { setedybdeMaksCM }),
    setehoydeMinCM: filterMinMax({ setehoydeMinCM }, { setehoydeMaksCM }),
    setehoydeMaksCM: filterMinMax({ setehoydeMinCM }, { setehoydeMaksCM }),
    brukervektMinKG: filterMinMax({ brukervektMinKG }, { brukervektMaksKG }),
    brukervektMaksKG: filterMinMax({ brukervektMinKG }, { brukervektMaksKG }),
    beregnetBarn: filterBeregnetBarn(beregnetBarn),
    fyllmateriale: filterFyllmateriale(fyllmateriale),
    materialeTrekk: filterMaterialeTrekk(materialeTrekk),
    leverandor: filterLeverandor(leverandor),
    produktkategori: filterProduktkategoriISO(produktkategori),
    rammeavtale: filterRammeavtale(rammeavtale),
  }

  const aggsFilter = (filterKey: FilterCategoryKeyServer, aggs: {}) => {
    const filters = Object.entries(filterKeyToAggsFilter)
      .filter(([key, v]) => key !== filterKey && v != null)
      .map(([_, v]) => v)

    if (vis && vis.length > 0) {
      filters.push(...filterVis(vis))
    }

    return {
      [filterKey]: {
        filter: {
          bool: {
            filter: filters,
          },
        },
        aggs,
      },
    }
  }

  const queryFilters: Array<any> = []

  if (isoCode) {
    queryFilters.push({
      match_bool_prefix: {
        [isoCategoryField]: isoCode,
      },
    })
  }

  // "Probably" hmsArtNr OR levartNr (supplierRef) (searchTerm is a number consisting of exactly 6 digits)
  if (searchTerm.length === 6 && !isNaN(parseInt(searchTerm))) {
    queryFilters.push({
      bool: {
        should: [
          {
            match: {
              hmsArtNr: {
                query: searchTerm,
              },
            },
          },
          {
            match: {
              supplierRef: {
                query: searchTerm,
              },
            },
          },
          ...(isoCodePrefix ? [{ prefix: { [isoCategoryField]: isoCodePrefix } }] : []),
        ],
      },
    })
  }

  const query = {
    bool: {
      ...searchTermQuery,
      filter: queryFilters,
    },
  }
  filterMinMax({ setebreddeMinCM }, { setebreddeMaksCM })
  const body: QueryObject = {
    from,
    size,
    track_scores: true,
    sort: sortOrderOpenSearch,
    query,
    post_filter: {
      bool: {
        filter: [
          filterLengde(lengdeMinCM, lengdeMaxCM),
          filterBredde(breddeMinCM, breddeMaxCM),
          filterTotalvekt(totalVektMinKG, totalVektMaxKG),
          filterMinMax({ setebreddeMinCM }, { setebreddeMaksCM }),
          filterMinMax({ setedybdeMinCM }, { setedybdeMaksCM }),
          filterMinMax({ setehoydeMinCM }, { setehoydeMaksCM }),
          filterMinMax({ brukervektMinKG }, { brukervektMaksKG }),
          filterBeregnetBarn(beregnetBarn),
          filterFyllmateriale(fyllmateriale),
          filterMaterialeTrekk(materialeTrekk),
          filterLeverandor(leverandor),
          filterProduktkategoriISO(produktkategori),
          filterRammeavtale(rammeavtale),
          ...filterVis(vis),
          filterStatus(status),
          filterCategory(categories),
          //Remove null values
        ].filter(Boolean),
      },
    },
    aggs: {
      ...aggsFilter('lengdeCM', toMinMaxAggs(`filters.lengdeCM`)),
      ...aggsFilter('breddeCM', toMinMaxAggs(`filters.breddeCM`)),
      ...aggsFilter('totalVektKG', toMinMaxAggs(`filters.totalVektKG`)),
      ...aggsFilter('setebreddeMinCM', toMinMaxAggs(`filters.setebreddeMinCM`)),
      ...aggsFilter('setebreddeMaksCM', toMinMaxAggs(`filters.setebreddeMaksCM`)),
      ...aggsFilter('setedybdeMinCM', toMinMaxAggs(`filters.setedybdeMinCM`)),
      ...aggsFilter('setedybdeMaksCM', toMinMaxAggs(`filters.setedybdeMaksCM`)),
      ...aggsFilter('setehoydeMinCM', toMinMaxAggs(`filters.setehoydeMinCM`)),
      ...aggsFilter('setehoydeMaksCM', toMinMaxAggs(`filters.setehoydeMaksCM`)),
      ...aggsFilter('brukervektMinKG', toMinMaxAggs(`filters.brukervektMinKG`)),
      ...aggsFilter('brukervektMaksKG', toMinMaxAggs(`filters.brukervektMaksKG`)),
      ...aggsFilter('beregnetBarn', {
        values: { terms: { field: 'filters.beregnetBarn', order: { _key: 'asc' } } },
      }),
      ...aggsFilter('fyllmateriale', {
        values: {
          terms: { field: 'filters.fyllmateriale', order: { _key: 'asc' }, size: 100 },
        },
      }),
      ...aggsFilter('materialeTrekk', {
        values: {
          terms: { field: 'filters.materialeTrekk', order: { _key: 'asc' }, size: 100 },
        },
      }),
      ...aggsFilter('leverandor', {
        values: {
          terms: { field: 'supplier.name', order: { _key: 'asc' }, size: 300 },
        },
      }),
      ...aggsFilter('produktkategori', {
        values: {
          terms: { field: 'isoCategoryName', size: 100 },
        },
      }),
      ...aggsFilter('rammeavtale', {
        values: {
          terms: { field: 'agreements.label', order: { _key: 'asc' }, size: 100 },
        },
      }),
    },
  }

  if (!dontCollapse) {
    body.collapse = {
      field: 'seriesId',
    }
  }

  return fetch(HM_SEARCH_URL + '/products/_search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
    .then((res) => res.json())
    .then((data) => {
      const products = dontCollapse
        ? data.hits.hits.length > 0
          ? new Array(mapProductFromSeriesId(data))
          : []
        : mapProductsFromCollapse(data)

      return {
        products: products,
        filters: mapFilters(data),
      }
    })
}

export const getProductsOnAgreement = ({
  agreementId,
  searchData,
  size = 5000,
  from = 0,
}: {
  agreementId: string
  searchData: SearchData
  size?: number
  from?: number
}): Promise<PostBucketResponse[]> => {
  const { searchTerm, filters: activeFilters } = searchData

  const { leverandor, delkontrakt } = activeFilters
  const allActiveFilters = [
    filterLeverandor(leverandor),
    filterDelkontrakt(delkontrakt),
    {
      term: {
        status: {
          value: 'ACTIVE',
        },
      },
    },
    filterMainProductsOnly(),
  ].filter(Boolean)

  const searchTermQuery = makeSearchTermQuery({ searchTerm, agreementId })

  const query = {
    bool: {
      filter: allActiveFilters,
      ...searchTermQuery,
    },
  }

  return fetch(HM_SEARCH_URL + '/products/_search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      size,
      from,
      sort: [{ 'agreements.postNr': 'asc' }, { 'agreements.rank': 'asc' }, { _id: 'asc' }],
      query,
      track_total_hits: true,
    }),
  })
    .then((res) => res.json())
    .then((data: SearchResponse) => {
      const bucketsMap = new Map<number, PostBucketResponse>()

      data.hits.hits.forEach((hit) => {
        const source = hit._source as ProductSourceResponse
        if (!source || !source.agreements) return

        // A product can belong to multiple agreements; only consider the current one
        const matchingAgreements = source.agreements.filter(
          (agreementOnProduct: AgreementInfoResponse) => agreementOnProduct.id === agreementId
        )

        matchingAgreements.forEach((agreementOnProduct: AgreementInfoResponse) => {
          const postNr = agreementOnProduct.postNr
          if (postNr == null) return

          let bucket = bucketsMap.get(postNr)
          if (!bucket) {
            bucket = {
              key: postNr,
              doc_count: 0,
              products: [],
            }
            bucketsMap.set(postNr, bucket)
          }

          bucket.products.push(hit)
          bucket.doc_count += 1
        })
      })

      // Return buckets sorted by postNr to preserve expected ordering
      return Array.from(bucketsMap.values()).sort((a, b) => a.key - b.key)
    })
}

export const getFiltersAgreement = ({ agreementId }: { agreementId: string }): Promise<FilterData> => {
  const query = {
    bool: {
      must: {
        term: {
          'agreements.id': {
            value: agreementId,
          },
        },
      },
    },
  }

  const filters = {
    leverandor: {
      filter: {
        bool: {
          filter: [],
        },
      },
      aggs: {
        values: {
          terms: { field: 'supplier.name', order: { _key: 'asc' }, size: 300 },
        },
      },
    },
  }

  return fetch(HM_SEARCH_URL + '/products/_search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      size: 0,
      query,
      aggs: { ...filters },
    }),
  })
    .then((res) => res.json())
    .then((data: any) => {
      const filters = {
        aggregations: {
          leverandor: data.aggregations.leverandor,
        },
      }
      return mapFilters(filters)
    })
}

const mapFilters = (data: any): FilterData => {
  const rawFilterData: RawFilterData = data.aggregations

  return Object.entries(rawFilterData)
    .filter(([_, data]) => data.doc_count > 0)
    .reduce((obj, [k, data]) => {
      const key = k as FilterCategoryKeyServer
      obj[key] = {
        total_doc_count: data.doc_count,
        values: data.buckets || data.values?.buckets || [],
        ...(data.min && { min: data.min.value }),
        ...(data.max && { max: data.max.value }),
      }

      return obj
    }, {} as FilterData)
}

export async function getAgreement(id: string): Promise<AgreementDocResponse> {
  const res = await fetch(HM_SEARCH_URL + `/agreements/_doc/${id}`, {
    method: 'GET',
  })
  return res.json()
}

export const fetchAgreementsByIds = async (agreementIds: string[]): Promise<Agreement[]> => {
  const res = await fetch(HM_SEARCH_URL + `/agreements/_search`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      size: agreementIds.length,
      query: {
        ids: {
          values: agreementIds,
        },
      },
    }),
  })

  if (!res.ok) {
    throw new Error(`Kunne ikke hente avtaler, status ${res.status}`)
  }

  const data: SearchResponse = await res.json()
  return data.hits.hits.map((hit) => mapAgreement(hit._source as AgreementsSourceResponse))
}

export async function getAgreementLabels(): Promise<AgreementLabel[]> {
  const res = await fetch(HM_SEARCH_URL + `/agreements/_search`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      size: 100,
      query: {
        term: {
          status: {
            value: 'ACTIVE',
          },
        },
      },
      _source: {
        includes: ['id', 'label', 'identifier', 'title', 'published', 'expired'],
      },
    }),
  })

  return res.json().then(mapAgreementLabels)
}

export async function getAllSuppliers(): Promise<Supplier[]> {
  const res = await fetch(HM_SEARCH_URL + `/suppliers/_search`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      size: 400,
      query: {
        term: {
          status: {
            value: 'ACTIVE',
          },
        },
      },
      sort: [
        {
          name_keyword: {
            order: 'asc',
          },
        },
      ],
      _source: {
        includes: [
          'id',
          'identifier',
          'postNr',
          'postLocation',
          'name',
          'address',
          'homepage',
          'status',
          'email',
          'phone',
        ],
      },
    }),
  })
  return res.json().then(mapSuppliers)
}

export async function getProductWithVariants(seriesId: string): Promise<SearchResponse> {
  let body = JSON.stringify({
    query: {
      bool: {
        must: {
          term: {
            seriesId: seriesId,
          },
        },
      },
    },
    size: 150,
  })

  if (seriesId.startsWith('HMDB')) {
    body = JSON.stringify({
      query: {
        bool: {
          must: {
            term: {
              identifier: seriesId,
            },
          },
        },
      },
      size: 150,
    })
  }

  const res = await fetch(HM_SEARCH_URL + '/products/_search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: body,
  })

  return res.json()
}

export async function getTechLabels(isoCategory: string): Promise<TechLabelDTO[]> {
  const res = await fetch(HM_GRUNNDATA_DB + `/api/v1/techlabels/${isoCategory}`, {
    method: 'GET',
    next: { revalidate: 300 },
  })

  return res.json()
}

export async function getAllTechLabels(): Promise<{ [key: string]: TechLabelDTO[] }> {
  const res = await fetch(HM_GRUNNDATA_DB + `/api/v1/techlabels`, {
    method: 'GET',
    next: { revalidate: 300 },
  })

  return res.json()
}

export async function getProductByHmsartnrWithVariants(hmsArtNr: string): Promise<SearchResponse> {
  const res = await fetch(HM_SEARCH_URL + '/products/_search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query: {
        bool: {
          must: {
            term: {
              hmsArtNr: hmsArtNr,
            },
          },
        },
      },
      size: 150,
    }),
  })

  return res.json()
}

export async function getProductFromHmsArtNrs(hmsArtNrs: string[]): Promise<Product[]> {
  const res = await fetch(HM_SEARCH_URL + '/products/_search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query: {
        bool: {
          must: {
            terms: {
              hmsArtNr: hmsArtNrs,
            },
          },
        },
      },
      size: 150,
    }),
  })

  return res.json().then(mapProductsFromCollapse)
}

export type FetchSeriesResponse = {
  products: Product[]
}

export const fetchProductsWithVariants = (seriesIds: string[]): Promise<FetchSeriesResponse> => {
  return fetch(HM_SEARCH_URL + '/products/_search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      size: 0,
      query: {
        bool: {
          must: {
            terms: {
              seriesId: seriesIds,
            },
          },
        },
      },
      sort: [{ _score: { order: 'desc' } }, { 'agreements.postNr': 'asc' }, { 'agreements.rank': 'asc' }],
      aggregations: {
        series_buckets: {
          composite: {
            sources: [
              {
                seriesId: {
                  terms: {
                    field: 'seriesId',
                  },
                },
              },
            ],
          },
          aggregations: {
            products: {
              top_hits: {
                size: 150,
              },
            },
          },
        },
      },
    }),
  })
    .then((res) => res.json())
    .then((data) => {
      return {
        products: mapProductsFromAggregation(data),
      }
    })
}

export const fetchProductsWithVariant = (variantIds: string[]): Promise<FetchSeriesResponse> => {
  return fetch(HM_SEARCH_URL + '/products/_search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query: {
        bool: {
          must: {
            terms: {
              id: variantIds,
            },
          },
        },
      },
    }),
  })
    .then((res) => res.json())
    .then((data) => {
      return {
        products: mapProductsWithoutAggregationOnSeries(data),
      }
    })
}

export type Suggestions = Array<{ text: string; data: ProductVariant }>

//TODO: Bør denne returnere Product? Vet ikke om vi trenger det
export const fetchSuggestions = (term: string): Promise<Suggestions> => {
  // Use shared exclusion list
  // const excludedIsoCategories = ['09540601', '09540901', '09540301']
  return fetch(HM_SEARCH_URL + '/products/_search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      suggest: {
        keywords_suggest: {
          prefix: term,
          completion: {
            field: 'keywords_suggest',
            skip_duplicates: true,
            contexts: {
              status: 'ACTIVE',
            },
            size: 20,
            fuzzy: {
              fuzziness: 'AUTO',
            },
          },
        },
      },
    }),
  })
    .then((res) => res.json())
    .then((data) => {
      const rawOptions = data.suggest.keywords_suggest.at(0)?.options ?? []
      const filtered = rawOptions.filter((suggestion: any) => {
        const iso = suggestion._source?.isoCategory
        return !iso || !EXCLUDED_ISO_CATEGORIES.includes(iso)
      })
      const suggestions: Suggestions = filtered.map((suggestion: any) => ({
        text: suggestion.text,
        data: mapProductVariant(suggestion._source),
      }))
      return suggestions
    })
}

export async function getNews(size: number = 100): Promise<News[]> {
  const res = await fetch(HM_SEARCH_URL + `/news/_search`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      size: size,
      query: {
        bool: {
          filter: [
            {
              term: {
                status: 'ACTIVE',
              },
            },
            {
              range: {
                expired: {
                  gt: 'now',
                },
              },
            },
          ],
        },
      },
      sort: [
        {
          published: {
            order: 'desc',
          },
        },
      ],
      _source: {
        includes: ['id', 'identifier', 'title', 'text', 'status', 'published', 'expired'],
      },
    }),
  })
  return res.json().then(mapAllNews)
}

export async function getNewsById(id: string): Promise<News | null> {
  const res = await fetch(HM_SEARCH_URL + `/news/_doc/${id}`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  })
  if (!res.ok) return null
  return res.json().then((data) => {
    const source = data._source || data
    return mapNews(source)
  })
}

export const fetcherGET: Fetcher<any, string> = (url) =>
  fetch(url, {
    method: 'GET',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
  }).then((res) => {
    if (!res.ok) {
      return res.json().then((data) => {
        throw new CustomError(data.errorMessage || res.statusText, res.status)
      })
    }
    return res.json()
  })

export class CustomError extends Error {
  status: number

  constructor(message: string, statusCode: number) {
    super(message)
    this.name = 'CustomError'
    this.status = statusCode
  }
}

export const fetcherModify = async (url: string, method: string, body?: any): Promise<any> => {
  const response = await fetch(url, {
    method,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })

  if (response.ok) {
    return Promise.resolve()
  } else {
    const json = await response.json()
    const error = { message: json?.message || response.statusText, status: response.status }
    return Promise.reject(error)
  }
}

export const fetchCompatibleProducts = (seriesId: string): Promise<ProductVariant[]> => {
  return fetch(HM_SEARCH_URL + '/products/_search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query: {
        bool: {
          must: [
            {
              term: {
                'attributes.compatibleWith.seriesIds': seriesId,
              },
            },
            {
              term: {
                status: 'ACTIVE',
              },
            },
          ],
        },
      },
      sort: [
        {
          hmsArtNr: {
            order: 'asc',
          },
        },
      ],
      size: 1000,
    }),
  })
    .then((res) => res.json())
    .then((data) => mapProductsVariants(data))
}

export const fetchWorkWithProducts = (seriesIds: string[]): Promise<FetchSeriesResponse> => {
  return fetch(HM_SEARCH_URL + '/products/_search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query: {
        bool: {
          must: [
            {
              terms: {
                seriesId: seriesIds,
              },
            },
            {
              term: {
                status: 'ACTIVE',
              },
            },
          ],
        },
      },
      sort: [
        {
          hmsArtNr: {
            order: 'asc',
          },
        },
      ],
      size: 100,
    }),
  })
    .then((res) => res.json())
    .then((data) => {
      return {
        products: mapProductsWithoutAggregationOnSeries(data),
      }
    })
}

export const fetchOtherProductsOnPost = ({
  postTitle,
  seriesId,
}: {
  postTitle: string
  seriesId: string
}): Promise<FetchSeriesResponse> => {
  return fetch(HM_SEARCH_URL + '/products/_search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query: {
        bool: {
          must: [
            {
              term: {
                'agreements.postTitle': postTitle,
              },
            },
            {
              term: {
                main: true,
              },
            },
            {
              term: {
                status: 'ACTIVE',
              },
            },
          ],
          must_not: [
            {
              term: {
                seriesId: seriesId,
              },
            },
          ],
        },
      },
      sort: [
        {
          'agreements.rank': {
            order: 'asc',
          },
        },
      ],
      size: 100,
      collapse: {
        field: 'seriesId',
      },
    }),
  })
    .then((res) => res.json())
    .then((data) => {
      return {
        products: mapProductsFromCollapse(data),
      }
    })
}

export type ProductVariantsPagination = {
  products: ProductVariant[]
  totalHits: number
}

export type ServicejobsPagination = {
  servicejobs: ServiceJob[]
  totalHits: number
}

export const fetchParts = ({
  searchTerm,
  currentPage,
  pageSize,
  id,
  isAgreement,
  spareParts,
  accessories,
  selectedSupplier,
}: {
  searchTerm: string
  currentPage: number
  pageSize: number
  id: string
  isAgreement?: boolean
  spareParts?: boolean
  accessories?: boolean
  selectedSupplier?: string
}): Promise<ProductVariantsPagination> => {
  const termQuery = {
    multi_match: {
      query: searchTerm,
      type: 'bool_prefix',
      operator: 'and',
      fields: ['title', 'hmsArtNr', 'supplierRef', 'supplier.name'],
      lenient: true,
    },
  }
  const compatibleWithSeriesQuery = {
    term: {
      'attributes.compatibleWith.seriesIds': !isAgreement ? id : '',
    },
  }
  const agreementQuery = {
    term: {
      'agreements.id': {
        value: isAgreement ? id : '',
      },
    },
  }
  const statusQuery = {
    term: {
      status: 'ACTIVE',
    },
  }

  const sparePartsQuery = [
    {
      term: {
        sparePart: true,
      },
    },
  ]

  const accessoriesQuery = [
    {
      term: {
        accessory: true,
      },
    },
  ]

  const selectedSupplierQuery = {
    term: { 'supplier.name': { value: selectedSupplier } },
  }

  let must: any[] = []
  must = must.concat([statusQuery])

  if (isAgreement) {
    must = must.concat(agreementQuery)
  } else {
    must = must.concat([compatibleWithSeriesQuery])
  }

  if (searchTerm) {
    must = must.concat([termQuery])
  }

  if (spareParts) {
    must = must.concat(sparePartsQuery)
  } else if (accessories) {
    must = must.concat(accessoriesQuery)
  }

  if (selectedSupplier) {
    must = must.concat([selectedSupplierQuery])
  }

  return fetch(HM_SEARCH_URL + `/products/_search`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      size: pageSize,
      from: pageSize * (currentPage - 1),
      query: {
        bool: {
          must: must,
        },
      },
      sort: [
        {
          hmsArtNr: {
            order: 'asc', // Change to 'desc' for descending order
          },
        },
      ],
      track_total_hits: true,
    }),
  })
    .then((res) => res.json())
    .then((data) => {
      return { products: mapProductsVariants(data), totalHits: data.hits.total.value }
    })
}

export const fetchTjenesterForAgreement = ({
  searchTerm,
  currentPage,
  pageSize,
  agreementId,
  selectedSupplier,
}: {
  searchTerm: string
  currentPage: number
  pageSize: number
  agreementId: string
  selectedSupplier?: string
}): Promise<ServicejobsPagination> => {
  const termQuery = {
    multi_match: {
      query: searchTerm,
      type: 'bool_prefix',
      operator: 'and',
      fields: ['title', 'hmsArtNr', 'supplierRef', 'supplier.name'],
      lenient: true,
    },
  }
  const agreementQuery = {
    term: {
      'agreements.agreementId': {
        value: agreementId,
      },
    },
  }
  const statusQuery = {
    term: {
      status: 'ACTIVE',
    },
  }

  const selectedSupplierQuery = {
    term: { 'supplier.name': { value: selectedSupplier } },
  }

  let must: any[] = []
  must = must.concat([statusQuery])
  must = must.concat(agreementQuery)

  if (searchTerm) {
    must = must.concat([termQuery])
  }

  if (selectedSupplier) {
    must = must.concat([selectedSupplierQuery])
  }

  return fetch(HM_SEARCH_URL + `/servicejobs/_search`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      size: pageSize,
      from: pageSize * (currentPage - 1),
      query: {
        bool: {
          must: must,
        },
      },
      sort: [
        {
          hmsArtNr: {
            order: 'asc', // Change to 'desc' for descending order
          },
        },
      ],
      track_total_hits: true,
    }),
  })
    .then((res) => res.json())
    .then((data) => {
      return { servicejobs: mapServicejobs(data), totalHits: data.hits.total.value }
    })
}
