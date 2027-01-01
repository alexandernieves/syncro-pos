"use client";

import * as React from "react";
import {
  ColumnDef,
  ColumnFiltersState,
  SortingState,
  VisibilityState,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import {
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconChevronsLeft,
  IconChevronsRight,
  IconLayoutColumns,
  IconSearch,
} from "@tabler/icons-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface PosTableProps<TData> {
  columns: ColumnDef<TData, any>[];
  data: TData[];
  loading?: boolean;
  searchPlaceholder?: string;
  searchColumn?: string;
  /** Extra actions rendered to the right of the search bar (e.g. "+ New" button) */
  actions?: React.ReactNode;
  /** Number of skeleton rows while loading */
  skeletonRows?: number;
  /** Selection state */
  rowSelection?: Record<string, boolean>;
  onRowSelectionChange?: (selection: any) => void;
  getRowId?: (row: TData) => string;
  bulkActions?: React.ReactNode;
  /** Opens a row (e.g. a detail drawer); rows become clickable */
  onRowClick?: (row: TData) => void;
  /** Text when there are no rows */
  emptyMessage?: React.ReactNode;
}

export function PosTable<TData>({
  columns,
  data,
  loading = false,
  searchPlaceholder = "Buscar...",
  searchColumn,
  actions,
  skeletonRows = 6,
  rowSelection = {},
  onRowSelectionChange,
  getRowId,
  bulkActions,
  onRowClick,
  emptyMessage = "Sin resultados.",
}: PosTableProps<TData>) {
  const [sorting, setSorting]               = React.useState<SortingState>([]);
  const [columnFilters, setColumnFilters]   = React.useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({});
  const [globalFilter, setGlobalFilter]     = React.useState("");
  const [pagination, setPagination]         = React.useState({ pageIndex: 0, pageSize: 10 });

  const table = useReactTable({
    data,
    columns,
    state: { sorting, columnFilters, columnVisibility, pagination, globalFilter, rowSelection },
    enableRowSelection: true,
    onRowSelectionChange: onRowSelectionChange,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onPaginationChange: setPagination,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getRowId: getRowId,
    globalFilterFn: "includesString",
  });

  return (
    <div className="flex flex-col gap-4 w-full">
      {/* ── Toolbar ── */}
      <div className="flex items-center gap-2 flex-wrap">
        {/* Search */}
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <IconSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            data-kbd-search
            placeholder={searchPlaceholder}
            value={globalFilter}
            onChange={e => setGlobalFilter(e.target.value)}
            className="pl-9"
          />
        </div>

        {/* Column visibility */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="gap-1">
              <IconLayoutColumns size={15} />
              <span className="hidden sm:inline">Columnas</span>
              <IconChevronDown size={13} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            {table
              .getAllColumns()
              .filter(col => col.getCanHide())
              .map(col => {
                const headerLabel =
                  typeof col.columnDef.header === "string"
                    ? col.columnDef.header
                    : col.id;
                return (
                  <DropdownMenuCheckboxItem
                    key={col.id}
                    className="capitalize"
                    checked={col.getIsVisible()}
                    onCheckedChange={val => col.toggleVisibility(!!val)}
                  >
                    {headerLabel}
                  </DropdownMenuCheckboxItem>
                );
              })}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Bulk Actions beside Columns */}
        {bulkActions && <div className="flex items-center gap-2">{bulkActions}</div>}

        {/* Extra actions slot */}
        {actions && <div className="ml-auto">{actions}</div>}
      </div>

      {/* ── Table ── */}
      <div className="rounded-xl border border-border bg-card shadow-[var(--card-shadow)] overflow-hidden">
        <Table>
          <TableHeader className="bg-[var(--surface-inset)] sticky top-0 z-10 border-b border-border">
            {table.getHeaderGroups().map(hg => (
              <TableRow key={hg.id}>
                {hg.headers.map(header => (
                  <TableHead key={header.id} colSpan={header.colSpan}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: skeletonRows }).map((_, i) => (
                <TableRow key={i}>
                  {columns.map((_, ci) => (
                    <TableCell key={ci}>
                      <Skeleton className="h-4 w-full" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : table.getRowModel().rows.length ? (
              table.getRowModel().rows.map(row => (
                <TableRow
                  key={row.id}
                  data-state={row.getIsSelected() && "selected"}
                  data-kbd-open={onRowClick ? "" : undefined}
                  className={cn("hover:bg-muted/50 transition-colors", onRowClick && "cursor-pointer")}
                  onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                >
                  {row.getVisibleCells().map(cell => (
                    <TableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={columns.length} className="p-0">
                  <EmptyState compact title={emptyMessage} />
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* ── Pagination ── */}
      <div className="flex items-center justify-between gap-2 sm:gap-4 flex-wrap">
        <p className="text-xs sm:text-sm text-muted-foreground">
          {table.getFilteredRowModel().rows.length} registro(s)
        </p>
        <div className="flex items-center gap-2 sm:gap-4">
          <div className="hidden items-center gap-2 sm:flex">
            <Label htmlFor="page-size" className="text-sm">Filas por página</Label>
            <Select
              value={`${table.getState().pagination.pageSize}`}
              onValueChange={val => table.setPageSize(Number(val))}
            >
              <SelectTrigger size="sm" className="w-20" id="page-size">
                <SelectValue />
              </SelectTrigger>
              <SelectContent side="top">
                {[10, 20, 50, 100, 500].map(size => (
                  <SelectItem key={size} value={`${size}`}>{size}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <span className="text-xs sm:text-sm font-medium whitespace-nowrap">
            Página {table.getState().pagination.pageIndex + 1} de {table.getPageCount() || 1}
          </span>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon" className="size-8 hidden lg:flex"
              onClick={() => table.setPageIndex(0)} disabled={!table.getCanPreviousPage()}>
              <IconChevronsLeft size={14} />
            </Button>
            <Button variant="outline" size="icon" className="size-8"
              data-kbd-page="prev" aria-label="Página anterior"
              onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>
              <IconChevronLeft size={14} />
            </Button>
            <Button variant="outline" size="icon" className="size-8"
              data-kbd-page="next" aria-label="Página siguiente"
              onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>
              <IconChevronRight size={14} />
            </Button>
            <Button variant="outline" size="icon" className="size-8 hidden lg:flex"
              onClick={() => table.setPageIndex(table.getPageCount() - 1)} disabled={!table.getCanNextPage()}>
              <IconChevronsRight size={14} />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
