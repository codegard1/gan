'use client';

import React, { useMemo, useState } from 'react';
import {
  Button,
  Dropdown,
  Input,
  Option,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Text
} from '@fluentui/react-components';
import {
  ArrowSortDownRegular,
  ArrowSortRegular,
  ArrowSortUpRegular,
  ChevronLeftRegular,
  ChevronRightRegular,
  SearchRegular
} from '@fluentui/react-icons';

export type ColumnDef<T> = {
  key: string;
  label: string;
  sortable?: boolean;
  sortValue?: (row: T) => string | number | boolean;
  render: (row: T) => React.ReactNode;
  minWidth?: number;
};

export type FacetFilter<T> = {
  key: string;
  label: string;
  options: { value: string; label: string }[];
  match: (row: T, value: string) => boolean;
};

export function SortableFilterableTable<T extends { id: number | string }>({
  rows,
  columns,
  searchPlaceholder = 'Filter rows...',
  searchText,
  facets = [],
  defaultSortKey,
  defaultSortDir = 'asc',
  pageSizeOptions = [25, 50, 100],
  defaultPageSize = 25,
  emptyText = 'No matching entries.',
  toolbarExtra
}: {
  rows: T[];
  columns: ColumnDef<T>[];
  searchPlaceholder?: string;
  searchText: (row: T) => string;
  facets?: FacetFilter<T>[];
  defaultSortKey?: string;
  defaultSortDir?: 'asc' | 'desc';
  pageSizeOptions?: number[];
  defaultPageSize?: number;
  emptyText?: string;
  toolbarExtra?: React.ReactNode;
}) {
  const [search, setSearch] = useState('');
  const [facetValues, setFacetValues] = useState<Record<string, string>>({});
  const [sortKey, setSortKey] = useState<string>(defaultSortKey ?? columns.find(c => c.sortable)?.key ?? '');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(defaultSortDir);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(row => {
      if (q && !searchText(row).toLowerCase().includes(q)) return false;
      for (const facet of facets) {
        const val = facetValues[facet.key];
        if (val && val !== '__all__' && !facet.match(row, val)) return false;
      }
      return true;
    });
  }, [rows, search, facetValues, facets, searchText]);

  const sorted = useMemo(() => {
    const col = columns.find(c => c.key === sortKey);
    if (!col || !col.sortable || !col.sortValue) return filtered;
    const copy = [...filtered];
    copy.sort((a, b) => {
      const va = col.sortValue!(a);
      const vb = col.sortValue!(b);
      let cmp = 0;
      if (typeof va === 'number' && typeof vb === 'number') cmp = va - vb;
      else if (typeof va === 'boolean' && typeof vb === 'boolean') cmp = Number(va) - Number(vb);
      else cmp = String(va).localeCompare(String(vb), undefined, { sensitivity: 'base' });
      return sortDir === 'desc' ? -cmp : cmp;
    });
    return copy;
  }, [filtered, columns, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sorted.slice(start, start + pageSize);
  }, [sorted, safePage, pageSize]);

  const toggleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <Input
            contentBefore={<SearchRegular />}
            placeholder={searchPlaceholder}
            value={search}
            onChange={(_, data) => { setSearch(data.value); setPage(1); }}
            style={{ minWidth: 220 }}
          />
          {facets.map(facet => (
            <Dropdown
              key={facet.key}
              placeholder={facet.label}
              value={
                facetValues[facet.key] && facetValues[facet.key] !== '__all__'
                  ? facet.options.find(o => o.value === facetValues[facet.key])?.label ?? facet.label
                  : `${facet.label}: All`
              }
              onOptionSelect={(_, data) => {
                setFacetValues(prev => ({ ...prev, [facet.key]: data.optionValue ?? '__all__' }));
                setPage(1);
              }}
              style={{ minWidth: 150 }}
            >
              <Option value="__all__" text={`${facet.label}: All`}>{`${facet.label}: All`}</Option>
              {facet.options.map(opt => (
                <Option key={opt.value} value={opt.value} text={opt.label}>{opt.label}</Option>
              ))}
            </Dropdown>
          ))}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <Text size={200} style={{ opacity: 0.75 }}>
            {sorted.length} row{sorted.length === 1 ? '' : 's'}
          </Text>
          {toolbarExtra}
        </div>
      </div>

      <div style={{ overflowX: 'auto', border: '1px solid var(--colorNeutralStroke2)', borderRadius: 8 }}>
        <Table size="small" aria-label="Sortable table">
          <TableHeader>
            <TableRow>
              {columns.map(col => (
                <TableHeaderCell key={col.key} style={{ minWidth: col.minWidth }}>
                  {col.sortable ? (
                    <Button
                      appearance="transparent"
                      size="small"
                      icon={
                        sortKey !== col.key ? <ArrowSortRegular /> :
                          sortDir === 'asc' ? <ArrowSortUpRegular /> : <ArrowSortDownRegular />
                      }
                      iconPosition="after"
                      onClick={() => toggleSort(col.key)}
                      style={{ padding: '2px 4px', fontWeight: 600 }}
                    >
                      {col.label}
                    </Button>
                  ) : (
                    <span style={{ fontWeight: 600 }}>{col.label}</span>
                  )}
                </TableHeaderCell>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {pageRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} style={{ textAlign: 'center', padding: 18, opacity: 0.7 }}>
                  {emptyText}
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map(row => (
                <TableRow key={row.id}>
                  {columns.map(col => (
                    <TableCell key={col.key}>{col.render(row)}</TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {sorted.length > Math.min(...pageSizeOptions) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Text size={200}>Page size:</Text>
            <Dropdown
              value={String(pageSize)}
              onOptionSelect={(_, data) => {
                setPageSize(Number(data.optionValue ?? defaultPageSize));
                setPage(1);
              }}
              style={{ minWidth: 80 }}
            >
              {pageSizeOptions.map(n => (
                <Option key={n} value={String(n)}>{String(n)}</Option>
              ))}
            </Dropdown>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Button
              size="small"
              icon={<ChevronLeftRegular />}
              disabled={safePage <= 1}
              onClick={() => setPage(p => Math.max(1, p - 1))}
            >
              Prev
            </Button>
            <Text size={200}>Page {safePage} / {totalPages}</Text>
            <Button
              size="small"
              icon={<ChevronRightRegular />}
              iconPosition="after"
              disabled={safePage >= totalPages}
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
