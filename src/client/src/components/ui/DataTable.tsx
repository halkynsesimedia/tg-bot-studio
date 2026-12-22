import { useStudioForm, useFormField, z } from '../../hooks/useStudioForm';
import React, { useMemo, useState } from 'react';
import {
  Box,
  Button,
  InputAdornment,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useTranslation } from 'react-i18next';

const searchTermSchema = z.object({ searchTerm: z.string() });

export interface Column<T> {
  id: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  sortable?: boolean;
  render?: (row: T) => React.ReactNode;
  getValue?: (row: T) => unknown;
}

export interface DataTableProps<T> {
  rows: T[];
  columns: Column<T>[];
  keyField: keyof T | ((row: T) => string | number);
  searchable?: boolean;
  searchPlaceholder?: string;
  searchFilter?: (row: T, query: string) => boolean;
  rowsPerPageOptions?: number[];
  defaultRowsPerPage?: number;
  emptyMessage?: string;
  ariaLabel?: string;
}

type Order = 'asc' | 'desc';

export default function DataTable<T extends Record<string, any>>({
  rows,
  columns,
  keyField,
  searchable = true,
  searchPlaceholder,
  searchFilter,
  rowsPerPageOptions = [10, 25, 50],
  defaultRowsPerPage = 10,
  emptyMessage,
  ariaLabel,
}: DataTableProps<T>): React.ReactElement {
  const { t } = useTranslation();
  const searchTermFormState = useStudioForm(() => ({ searchTerm: '' }), searchTermSchema);
  const [searchTerm, setSearchTerm] = useFormField(searchTermFormState, 'searchTerm');
  const [orderBy, setOrderBy] = useState<string | null>(null);
  const [order, setOrder] = useState<Order>('asc');
  const [requestedPage, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(defaultRowsPerPage);
  const resolvedSearchPlaceholder = searchPlaceholder ?? t('common.searchPlaceholder');
  const resolvedEmptyMessage = emptyMessage ?? t('common.noRecords');
  const resolvedAriaLabel = ariaLabel ?? t('common.dataTable');

  const handleRequestSort = (property: string) => {
    const isAsc = orderBy === property && order === 'asc';
    setOrder(isAsc ? 'desc' : 'asc');
    setOrderBy(property);
  };

  const filteredRows = useMemo(() => {
    if (!searchTerm.trim()) return rows;
    const q = searchTerm.toLowerCase().trim();
    if (searchFilter) {
      return rows.filter((row) => searchFilter(row, q));
    }
    // Default search across all properties or column getters
    return rows.filter((row) => {
      return columns.some((col) => {
        const val = col.getValue ? col.getValue(row) : row[col.id];
        return val !== null && val !== undefined && String(val).toLowerCase().includes(q);
      });
    });
  }, [rows, searchTerm, searchFilter, columns]);

  const sortedRows = useMemo(() => {
    if (!orderBy) return filteredRows;
    const col = columns.find((c) => c.id === orderBy);
    return [...filteredRows].sort((a, b) => {
      const aVal = col?.getValue ? col.getValue(a) : a[orderBy];
      const bVal = col?.getValue ? col.getValue(b) : b[orderBy];

      if (aVal === bVal) return 0;
      if (aVal === null || aVal === undefined) return 1;
      if (bVal === null || bVal === undefined) return -1;

      let comparison: number;
      if (typeof aVal === 'number' && typeof bVal === 'number') {
        comparison = aVal - bVal;
      } else {
        comparison = String(aVal).localeCompare(String(bVal));
      }
      return order === 'desc' ? -comparison : comparison;
    });
  }, [filteredRows, orderBy, order, columns]);

  const page = Math.min(requestedPage, Math.max(0, Math.ceil(sortedRows.length / rowsPerPage) - 1));
  React.useEffect(() => {
    if (page !== requestedPage) setPage(page);
  }, [page, requestedPage]);
  const root = React.useRef<HTMLDivElement>(null);
  const activeRow = React.useRef<number | null>(null);
  const previousCount = React.useRef(sortedRows.length);
  React.useEffect(() => {
    const removed = previousCount.current > sortedRows.length;
    previousCount.current = sortedRows.length;
    const last = activeRow.current;
    const table = root.current;
    if (!removed || last === null || !table) return;
    const timer = requestAnimationFrame(() => {
      if (document.activeElement !== document.body && document.activeElement?.isConnected) return;
      const rows = table.querySelectorAll('tbody tr');
      const next = rows[Math.min(last, rows.length - 1)]?.querySelector<HTMLElement>(
        'button:not(:disabled),a[href]',
      );
      (next ?? table.querySelector('input') ?? table).focus();
    });
    return () => cancelAnimationFrame(timer);
  }, [sortedRows.length]);
  const paginatedRows = useMemo(() => {
    const start = page * rowsPerPage;
    return sortedRows.slice(start, start + rowsPerPage);
  }, [sortedRows, page, rowsPerPage]);

  const handleChangePage = (_: unknown, newPage: number) => {
    setPage(newPage);
  };

  const handleChangeRowsPerPage = (event: React.ChangeEvent<HTMLInputElement>) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  };

  const getKey = (row: T): string | number => {
    if (typeof keyField === 'function') return keyField(row);
    return row[keyField];
  };

  return (
    <Box ref={root} tabIndex={-1} sx={{ minWidth: 0 }}>
      {searchable && (
        <Box sx={{ mb: 2 }}>
          <TextField
            size="small"
            fullWidth
            placeholder={resolvedSearchPlaceholder}
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(0);
            }}
            slotProps={{
              htmlInput: { 'aria-label': resolvedSearchPlaceholder },
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" color="action" />
                  </InputAdornment>
                ),
              },
            }}
          />
        </Box>
      )}

      <TableContainer
        component={Paper}
        variant="outlined"
        sx={{ overflowX: 'auto', borderRadius: 2 }}
      >
        <Table size="small" aria-label={resolvedAriaLabel}>
          <TableHead>
            <TableRow>
              {columns.map((col) => (
                <TableCell
                  key={col.id}
                  align={col.align ?? 'left'}
                  sortDirection={orderBy === col.id ? order : false}
                >
                  {col.sortable !== false ? (
                    <TableSortLabel
                      active={orderBy === col.id}
                      direction={orderBy === col.id ? order : 'asc'}
                      onClick={() => handleRequestSort(col.id)}
                    >
                      {col.label}
                    </TableSortLabel>
                  ) : (
                    col.label
                  )}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {paginatedRows.map((row, index) => (
              <TableRow
                key={getKey(row)}
                onFocusCapture={() => {
                  activeRow.current = index;
                }}
                hover
              >
                {columns.map((col) => (
                  <TableCell key={col.id} align={col.align ?? 'left'}>
                    {col.render
                      ? col.render(row)
                      : String(col.getValue ? (col.getValue(row) ?? '') : (row[col.id] ?? ''))}
                  </TableCell>
                ))}
              </TableRow>
            ))}
            {paginatedRows.length === 0 && (
              <TableRow>
                <TableCell colSpan={columns.length} align="center" sx={{ py: 3 }}>
                  <Typography
                    variant="body2"
                    sx={{
                      color: 'text.secondary',
                    }}
                  >
                    {searchTerm.trim() ? t('studio.noMatches') : resolvedEmptyMessage}
                  </Typography>
                  {searchTerm.trim() && (
                    <Button
                      onClick={() => {
                        setSearchTerm('');
                        root.current?.querySelector('input')?.focus();
                      }}
                    >
                      {t('nav.clearSearch')}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <TablePagination
        labelRowsPerPage={t('guide.rows')}
        labelDisplayedRows={({ from, to, count }) =>
          count === 0 ? t('ux.emptyRows') : t('ux.pageRows', { from, to, count })
        }
        getItemAriaLabel={(type) => t('ux.page.' + type)}
        rowsPerPageOptions={rowsPerPageOptions}
        component="div"
        count={sortedRows.length}
        rowsPerPage={rowsPerPage}
        page={page}
        onPageChange={handleChangePage}
        onRowsPerPageChange={handleChangeRowsPerPage}
      />
    </Box>
  );
}
