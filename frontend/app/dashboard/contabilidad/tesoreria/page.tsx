"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  IconArrowLeft,
  IconArrowsExchange,
  IconBuildingBank,
  IconCash,
  IconCheck,
  IconCircleCheck,
  IconCreditCard,
  IconEdit,
  IconLoader2,
  IconPlus,
  IconRefresh,
  IconWallet,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { API_URL } from "@/lib/constants";
import { enqueueOfflineAction, readLocalCache, saveLocalCache } from "@/lib/db";
import { useCurrency } from "@/context/CurrencyContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type TreasuryAccount = {
  id: string;
  name: string;
  type: "CASH_DRAWER" | "BANK" | "POS_CARD" | "DIGITAL_WALLET" | "OTHER";
  currency: "USD" | "VES" | "EUR" | "COP";
  openingBalance: number;
  currentBalance: number;
  balanceUsd: number;
  defaultForMethod?: string | null;
  isActive: boolean;
  notes?: string | null;
};

type TreasuryTx = {
  id: string;
  accountId: string;
  type: string;
  amountUsd: number;
  amountCurrency: number;
  currency: string;
  exchangeRate: number;
  source: string;
  description: string;
  feeAmount?: number | null;
  reconciledAt?: string | null;
  reconciledBy?: string | null;
  occurredAt: string;
  account?: { name: string; currency: string; type: string };
};

const TYPE_META: Record<string, { label: string; icon: any; tone: string }> = {
  CASH_DRAWER: { label: "Caja / Gaveta", icon: IconCash, tone: "text-emerald-600 bg-emerald-500/10" },
  BANK: { label: "Banco", icon: IconBuildingBank, tone: "text-blue-600 bg-blue-500/10" },
  POS_CARD: { label: "Punto por liquidar", icon: IconCreditCard, tone: "text-purple-600 bg-purple-500/10" },
  DIGITAL_WALLET: { label: "Billetera digital", icon: IconWallet, tone: "text-amber-600 bg-amber-500/10" },
  OTHER: { label: "Otra cuenta", icon: IconWallet, tone: "text-muted-foreground bg-muted" },
};

const fmtNative = (n: number, cur: string) => {
  const sym = cur === "VES" ? "Bs " : cur === "EUR" ? "€" : cur === "COP" ? "COP " : "$";
  return `${sym}${Number(n || 0).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export default function TreasuryPage() {
  const { exchangeRate } = useCurrency();
  const [accounts, setAccounts] = useState<TreasuryAccount[]>([]);
  const [transactions, setTransactions] = useState<TreasuryTx[]>([]);
  const [totalCashUsd, setTotalCashUsd] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selectedAccountId, setSelectedAccountId] = useState<string>("ALL");
  const [reconcileFilter, setReconcileFilter] = useState<"ALL" | "PENDING" | "RECONCILED">("ALL");

  // Account Modal
  const [accModalOpen, setAccModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState<TreasuryAccount | null>(null);
  const [accForm, setAccForm] = useState({
    name: "",
    type: "BANK",
    currency: "VES",
    openingBalance: "0",
    defaultForMethod: "NONE",
    notes: "",
  });

  // Transfer Modal
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferForm, setTransferForm] = useState({
    fromAccountId: "",
    toAccountId: "",
    amount: "",
    feeAmount: "",
    exchangeRate: String(exchangeRate || ""),
    description: "",
  });
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const branchId = typeof window !== "undefined" ? localStorage.getItem("currentBranchId") || "" : "";
    const cacheKey = `treasury-dashboard:${branchId || "all"}`;
    const cached = await readLocalCache<any>(cacheKey);
    if (cached) {
      setAccounts(cached.accounts || []);
      setTransactions(cached.transactions || []);
      setTotalCashUsd(cached.totalCashUsd || 0);
    }

    if (!navigator.onLine) {
      setLoading(false);
      return;
    }

    try {
      const token = localStorage.getItem("token");
      const q = branchId ? `?branchId=${encodeURIComponent(branchId)}` : "";
      const res = await fetch(`${API_URL}/accounting/accounts${q}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setAccounts(data.accounts || []);
        setTransactions(data.transactions || []);
        setTotalCashUsd(data.totalCashUsd || 0);
        await saveLocalCache(cacheKey, data);
      }
    } catch {
      if (!cached && !silent) toast.error("No se pudieron cargar las cuentas de tesorería");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (exchangeRate > 0 && !transferForm.exchangeRate) {
      setTransferForm((f) => ({ ...f, exchangeRate: String(exchangeRate) }));
    }
  }, [exchangeRate, transferForm.exchangeRate]);

  const openNewAccount = () => {
    setEditingAcc(null);
    setAccForm({ name: "", type: "BANK", currency: "VES", openingBalance: "0", defaultForMethod: "NONE", notes: "" });
    setAccModalOpen(true);
  };

  const openEditAccount = (acc: TreasuryAccount) => {
    setEditingAcc(acc);
    setAccForm({
      name: acc.name,
      type: acc.type,
      currency: acc.currency,
      openingBalance: String(acc.openingBalance ?? 0),
      defaultForMethod: acc.defaultForMethod || "NONE",
      notes: acc.notes || "",
    });
    setAccModalOpen(true);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accForm.name.trim()) return toast.error("Escribe el nombre de la cuenta");
    setSaving(true);
    const body = {
      name: accForm.name.trim(),
      type: accForm.type,
      currency: accForm.currency,
      openingBalance: Number(accForm.openingBalance || 0),
      defaultForMethod: accForm.defaultForMethod === "NONE" ? null : accForm.defaultForMethod,
      notes: accForm.notes.trim() || null,
    };

    try {
      const path = editingAcc ? `/accounting/accounts/${editingAcc.id}` : "/accounting/accounts";
      const method = editingAcc ? "PATCH" : "POST";

      if (!navigator.onLine) {
        await enqueueOfflineAction("GENERIC_REQUEST", { path, method, body });
        toast.success("Guardado en modo offline · se sincronizará al volver el internet");
        setAccModalOpen(false);
        return;
      }

      const token = localStorage.getItem("token");
      const res = await fetch(`${API_URL}${path}`, {
        method,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Error guardando cuenta");
      toast.success(editingAcc ? "Cuenta actualizada" : "Cuenta creada correctamente");
      setAccModalOpen(false);
      await loadData(true);
    } catch (err: any) {
      if (!navigator.onLine) {
        const path = editingAcc ? `/accounting/accounts/${editingAcc.id}` : "/accounting/accounts";
        await enqueueOfflineAction("GENERIC_REQUEST", { path, method: editingAcc ? "PATCH" : "POST", body });
        toast.success("Guardado offline · pendiente de sincronizar");
        setAccModalOpen(false);
      } else {
        toast.error(err.message || "Error al guardar cuenta");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(transferForm.amount);
    if (!transferForm.fromAccountId || !transferForm.toAccountId) {
      return toast.error("Selecciona cuenta origen y destino");
    }
    if (transferForm.fromAccountId === transferForm.toAccountId) {
      return toast.error("La cuenta origen y destino deben ser distintas");
    }
    if (!(amount > 0)) return toast.error("Ingresa un monto válido mayor a cero");

    setSaving(true);
    const body = {
      fromAccountId: transferForm.fromAccountId,
      toAccountId: transferForm.toAccountId,
      amount,
      feeAmount: Number(transferForm.feeAmount) > 0 ? Number(transferForm.feeAmount) : undefined,
      exchangeRate: Number(transferForm.exchangeRate) > 0 ? Number(transferForm.exchangeRate) : undefined,
      description: transferForm.description.trim() || undefined,
    };

    try {
      if (!navigator.onLine) {
        await enqueueOfflineAction("GENERIC_REQUEST", { path: "/accounting/transfers", method: "POST", body });
        toast.success("Transferencia en cola offline · se aplicará al volver el internet");
        setTransferOpen(false);
        return;
      }

      const token = localStorage.getItem("token");
      const res = await fetch(`${API_URL}/accounting/transfers`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "No se pudo transferir");
      toast.success("Transferencia interna registrada sin alterar ingresos ni gastos");
      setTransferOpen(false);
      setTransferForm((f) => ({ ...f, amount: "", feeAmount: "", description: "" }));
      await loadData(true);
    } catch (err: any) {
      toast.error(err.message || "Error registrando transferencia");
    } finally {
      setSaving(false);
    }
  };

  const toggleReconcile = async (t: TreasuryTx) => {
    const nextState = !t.reconciledAt;
    const prevTransactions = transactions;
    setTransactions((prev) =>
      prev.map((row) =>
        row.id === t.id
          ? { ...row, reconciledAt: nextState ? new Date().toISOString() : null }
          : row,
      ),
    );
    const path = `/accounting/transactions/${t.id}/reconcile`;
    const body = { reconciled: nextState };
    try {
      if (!navigator.onLine) {
        await enqueueOfflineAction("GENERIC_REQUEST", { path, method: "PATCH", body });
        toast.success(nextState ? "Marcado como verificado (offline)" : "Marca quitada (offline)");
        return;
      }
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_URL}${path}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error("No se pudo actualizar");
      toast.success(nextState ? "Verificado contra el banco" : "Movido a por conciliar");
    } catch {
      setTransactions(prevTransactions);
      toast.error("Error al conciliar movimiento");
    }
  };

  const filteredTx = transactions.filter((t) => {
    if (selectedAccountId !== "ALL" && t.accountId !== selectedAccountId) return false;
    if (reconcileFilter === "PENDING" && t.reconciledAt) return false;
    if (reconcileFilter === "RECONCILED" && !t.reconciledAt) return false;
    return true;
  });

  return (
    <div className="flex flex-1 flex-col gap-6 p-4 md:p-6 max-w-7xl w-full mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild className="rounded-xl">
            <Link href="/dashboard/contabilidad">
              <IconArrowLeft size={18} />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <IconBuildingBank size={24} className="text-primary" />
              Cajas, bancos y billeteras
            </h1>
            <p className="text-sm text-muted-foreground">
              Control real de tu dinero disponible por cuenta. Las transferencias entre cuentas no duplican ingresos ni gastos.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => loadData()} className="gap-1.5 rounded-xl">
            <IconRefresh size={15} /> Actualizar
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (accounts.length >= 2 && !transferForm.fromAccountId) {
                setTransferForm((f) => ({
                  ...f,
                  fromAccountId: accounts[0].id,
                  toAccountId: accounts[1].id,
                }));
              }
              setTransferOpen(true);
            }}
            className="gap-1.5 rounded-xl"
          >
            <IconArrowsExchange size={16} /> Transferir entre cuentas
          </Button>
          <Button size="sm" onClick={openNewAccount} className="gap-1.5 rounded-xl">
            <IconPlus size={16} /> Nueva cuenta
          </Button>
        </div>
      </div>

      {/* Total Consolidated Banner */}
      <Card className="bg-primary/5 border-primary/20">
        <CardContent className="p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Disponibilidad total consolidada (Cajas + Bancos + Billeteras)</p>
            <p className="text-3xl font-black text-primary tabular-nums mt-1">
              ${totalCashUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
            </p>
          </div>
          <div className="text-xs text-muted-foreground text-right">
            <p>Tasa BCV referencia: <span className="font-semibold text-foreground">Bs {(exchangeRate || 1).toLocaleString("es-VE", { minimumFractionDigits: 2 })}</span></p>
            <p className="mt-0.5">{accounts.filter((a) => a.isActive).length} cuentas activas</p>
          </div>
        </CardContent>
      </Card>

      {/* Accounts Grid */}
      {loading ? (
        <div className="py-16 flex justify-center">
          <IconLoader2 className="animate-spin text-primary" size={28} />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {accounts.map((acc) => {
            const meta = TYPE_META[acc.type] || TYPE_META.OTHER;
            const Icon = meta.icon;
            const isSelected = selectedAccountId === acc.id;
            return (
              <Card
                key={acc.id}
                className={`cursor-pointer transition-all hover:shadow-md ${isSelected ? "ring-2 ring-primary" : ""}`}
                onClick={() => setSelectedAccountId(isSelected ? "ALL" : acc.id)}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className={`p-2 rounded-xl ${meta.tone}`}>
                        <Icon size={18} />
                      </div>
                      <div>
                        <CardTitle className="text-base leading-tight">{acc.name}</CardTitle>
                        <CardDescription className="text-xs mt-0.5">{meta.label} · {acc.currency}</CardDescription>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 rounded-lg"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditAccount(acc);
                      }}
                    >
                      <IconEdit size={14} />
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="pt-2">
                  <div className="text-2xl font-black tabular-nums">
                    {fmtNative(acc.currentBalance, acc.currency)}
                  </div>
                  {acc.currency !== "USD" && (
                    <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                      Equivale aprox. a ${(acc.balanceUsd || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })} USD
                    </p>
                  )}
                  <div className="flex items-center justify-between mt-3 pt-2 border-t text-[11px] text-muted-foreground">
                    <span>Saldo inicial: {fmtNative(acc.openingBalance, acc.currency)}</span>
                    {acc.defaultForMethod && (
                      <Badge variant="outline" className="text-[10px]">
                        Auto: {acc.defaultForMethod}
                      </Badge>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Transactions Ledger */}
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <CardTitle className="text-base">
              Movimientos de tesorería {selectedAccountId !== "ALL" ? `· ${accounts.find((a) => a.id === selectedAccountId)?.name}` : ""}
            </CardTitle>
            <CardDescription>
              Entradas por ventas/abonos, salidas por gastos/proveedores, traslados internos y conciliación bancaria (✓).
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(["ALL", "PENDING", "RECONCILED"] as const).map((f) => (
              <Button
                key={f}
                variant={reconcileFilter === f ? "default" : "outline"}
                size="sm"
                className="h-7 px-2.5 text-xs rounded-lg"
                onClick={() => setReconcileFilter(f)}
              >
                {f === "ALL" ? "Todos" : f === "PENDING" ? "Por conciliar" : "Verificados ✓"}
              </Button>
            ))}
            {selectedAccountId !== "ALL" && (
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setSelectedAccountId("ALL")}>
                Ver cuentas
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {filteredTx.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Aún no hay movimientos registrados en esta vista. Cada venta, gasto, pago a proveedor o traslado aparecerá aquí automáticamente.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-xs text-muted-foreground border-b">
                  <tr>
                    <th className="py-2.5 px-3 text-left">Fecha</th>
                    <th className="py-2.5 px-3 text-left">Cuenta</th>
                    <th className="py-2.5 px-3 text-left">Concepto</th>
                    <th className="py-2.5 px-3 text-left">Tipo</th>
                    <th className="py-2.5 px-3 text-right">Monto cuenta</th>
                    <th className="py-2.5 px-3 text-right">Equiv. USD</th>
                    <th className="py-2.5 px-3 text-center">Banco</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredTx.map((t) => {
                    const isIn = t.type === "IN" || t.type === "TRANSFER_IN" || t.type === "OPENING";
                    return (
                      <tr key={t.id} className="hover:bg-muted/20">
                        <td className="py-2.5 px-3 text-xs text-muted-foreground whitespace-nowrap">
                          {new Date(t.occurredAt).toLocaleString("es-VE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-xs">{t.account?.name || "Cuenta"}</td>
                        <td className="py-2.5 px-3 text-xs">{t.description}</td>
                        <td className="py-2.5 px-3">
                          <Badge variant="outline" className="text-[10px]">
                            {t.type === "TRANSFER_IN" || t.type === "TRANSFER_OUT" ? "Traslado" : t.source}
                          </Badge>
                        </td>
                        <td className={`py-2.5 px-3 text-right font-bold tabular-nums text-xs ${isIn ? "text-emerald-600" : "text-rose-600"}`}>
                          {isIn ? "+" : "-"}{fmtNative(t.amountCurrency, t.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-xs text-muted-foreground tabular-nums">
                          ${Number(t.amountUsd || 0).toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <Button
                            variant={t.reconciledAt ? "default" : "outline"}
                            size="sm"
                            className={`h-7 px-2 text-[11px] gap-1 rounded-lg ${t.reconciledAt ? "bg-emerald-600 hover:bg-emerald-700 text-white" : ""}`}
                            onClick={() => void toggleReconcile(t)}
                            title={t.reconciledAt ? "Verificado en estado de cuenta (clic para desmarcar)" : "Marcar como verificado en banco"}
                          >
                            {t.reconciledAt ? <IconCircleCheck size={13} /> : <IconCheck size={13} />}
                            {t.reconciledAt ? "OK" : "Tildar"}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create / Edit Account Dialog */}
      <Dialog open={accModalOpen} onOpenChange={setAccModalOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>{editingAcc ? "Editar cuenta" : "Nueva cuenta de caja o banco"}</DialogTitle>
            <DialogDescription>
              Configura cuentas reales para saber cuánto tienes en gavetas, bancos o billeteras.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveAccount} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Nombre de la cuenta</Label>
              <Input
                placeholder="Ej. Banco Banesco Principal"
                value={accForm.name}
                onChange={(e) => setAccForm({ ...accForm, name: e.target.value })}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Tipo</Label>
                <Select value={accForm.type} onValueChange={(v) => setAccForm({ ...accForm, type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CASH_DRAWER">Caja / Gaveta</SelectItem>
                    <SelectItem value="BANK">Cuenta bancaria</SelectItem>
                    <SelectItem value="POS_CARD">Punto por liquidar</SelectItem>
                    <SelectItem value="DIGITAL_WALLET">Billetera digital</SelectItem>
                    <SelectItem value="OTHER">Otra</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Moneda</Label>
                <Select value={accForm.currency} onValueChange={(v) => setAccForm({ ...accForm, currency: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="USD">Dólares ($ USD)</SelectItem>
                    <SelectItem value="VES">Bolívares (Bs VES)</SelectItem>
                    <SelectItem value="EUR">Euros (€ EUR)</SelectItem>
                    <SelectItem value="COP">Pesos (COP)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Saldo inicial ({accForm.currency})</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={accForm.openingBalance}
                  onChange={(e) => setAccForm({ ...accForm, openingBalance: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Método POS automático</Label>
                <Select value={accForm.defaultForMethod} onValueChange={(v) => setAccForm({ ...accForm, defaultForMethod: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">Ninguno (manual)</SelectItem>
                    <SelectItem value="CASH">Efectivo (POS)</SelectItem>
                    <SelectItem value="CARD">Tarjeta / Punto</SelectItem>
                    <SelectItem value="TRANSFER">Transferencia</SelectItem>
                    <SelectItem value="PAGO_MOVIL">Pago Móvil</SelectItem>
                    <SelectItem value="BINANCE">Binance / Zelle</SelectItem>
                    <SelectItem value="ZINLI">Zinli</SelectItem>
                    <SelectItem value="PAYPAL">PayPal</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Notas (opcional)</Label>
              <Input
                placeholder="Ej. Últimos 4 dígitos o banco"
                value={accForm.notes}
                onChange={(e) => setAccForm({ ...accForm, notes: e.target.value })}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setAccModalOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving ? <IconLoader2 className="animate-spin mr-1.5" size={16} /> : null}
                Guardar cuenta
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Internal Transfer Dialog */}
      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Transferencia interna entre cuentas</DialogTitle>
            <DialogDescription>
              Mueve dinero (ej. depositar efectivo al banco, liquidar lote de punto de venta o cambiar USD a Bs) sin afectar ganancias ni gastos.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleTransfer} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Cuenta origen (sale)</Label>
              <Select value={transferForm.fromAccountId} onValueChange={(v) => setTransferForm({ ...transferForm, fromAccountId: v })}>
                <SelectTrigger><SelectValue placeholder="Elige cuenta origen" /></SelectTrigger>
                <SelectContent>
                  {accounts.filter((a) => a.isActive).map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name} ({fmtNative(a.currentBalance, a.currency)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Cuenta destino (entra)</Label>
              <Select value={transferForm.toAccountId} onValueChange={(v) => setTransferForm({ ...transferForm, toAccountId: v })}>
                <SelectTrigger><SelectValue placeholder="Elige cuenta destino" /></SelectTrigger>
                <SelectContent>
                  {accounts.filter((a) => a.isActive).map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name} ({fmtNative(a.currentBalance, a.currency)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>
                  Monto en {accounts.find((a) => a.id === transferForm.fromAccountId)?.currency || "moneda origen"}
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={transferForm.amount}
                  onChange={(e) => setTransferForm({ ...transferForm, amount: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Tasa de cambio (Bs/$)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={transferForm.exchangeRate}
                  onChange={(e) => setTransferForm({ ...transferForm, exchangeRate: e.target.value })}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>
                  Comisión retenida por el banco ({accounts.find((a) => a.id === transferForm.fromAccountId)?.currency || "moneda origen"})
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="0.00 (opcional)"
                  value={transferForm.feeAmount}
                  onChange={(e) => setTransferForm({ ...transferForm, feeAmount: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Concepto (opcional)</Label>
                <Input
                  placeholder="Ej. Liquidación lote punto"
                  value={transferForm.description}
                  onChange={(e) => setTransferForm({ ...transferForm, description: e.target.value })}
                />
              </div>
            </div>
            {Number(transferForm.amount) > 0 && Number(transferForm.feeAmount) > 0 && Number(transferForm.feeAmount) < Number(transferForm.amount) && (
              <div className="rounded-lg border bg-muted/30 p-2.5 text-xs text-muted-foreground">
                Entra neto a destino:{" "}
                <span className="font-semibold text-foreground">
                  {fmtNative(
                    Number(transferForm.amount) - Number(transferForm.feeAmount),
                    accounts.find((a) => a.id === transferForm.fromAccountId)?.currency || "USD",
                  )}
                </span>{" "}
                · Gasto comisión bancaria:{" "}
                <span className="font-semibold text-rose-600">
                  {fmtNative(
                    Number(transferForm.feeAmount),
                    accounts.find((a) => a.id === transferForm.fromAccountId)?.currency || "USD",
                  )}
                </span>
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setTransferOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving ? <IconLoader2 className="animate-spin mr-1.5" size={16} /> : null}
                Confirmar traslado
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
