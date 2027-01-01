"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  IconAlertTriangle,
  IconArrowLeft,
  IconCheck,
  IconLoader2,
  IconRefresh,
  IconScale,
  IconTruckDelivery,
  IconUsers,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { API_URL } from "@/lib/constants";
import { enqueueOfflineAction, readLocalCache, saveLocalCache } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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

export default function PayablesReceivablesPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Pay Supplier Invoice Modal
  const [payingInvoice, setPayingInvoice] = useState<any>(null);
  const [payForm, setPayForm] = useState({
    amount: "",
    method: "TRANSFER",
    treasuryAccountId: "",
    reference: "",
  });

  // Collect Client Debt Modal
  const [collectingClient, setCollectingClient] = useState<any>(null);
  const [collectForm, setCollectForm] = useState({
    amount: "",
    method: "CASH",
    treasuryAccountId: "",
    notes: "",
  });

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const cacheKey = "accounting-payables-receivables";
    const cached = await readLocalCache<any>(cacheKey);
    if (cached) setData(cached);

    if (!navigator.onLine) {
      setLoading(false);
      return;
    }

    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_URL}/accounting/payables-receivables`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const json = await res.json();
        setData(json);
        await saveLocalCache(cacheKey, json);
      }
    } catch {
      if (!cached && !silent) toast.error("No se pudieron cargar las cuentas por pagar y cobrar");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handlePaySupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingInvoice) return;
    const amount = Number(payForm.amount);
    if (!(amount > 0)) return toast.error("Monto inválido");
    setSaving(true);
    const body = {
      supplierId: payingInvoice.supplierId,
      invoiceIds: [payingInvoice.id],
      amount,
      method: payForm.method,
      treasuryAccountId: payForm.treasuryAccountId || undefined,
      reference: payForm.reference.trim() || undefined,
      branchId: typeof window !== "undefined" ? localStorage.getItem("currentBranchId") || undefined : undefined,
    };

    try {
      if (!navigator.onLine) {
        await enqueueOfflineAction("GENERIC_REQUEST", { path: "/supplier-payments", method: "POST", body });
        toast.success("Pago a proveedor guardado offline · se sincronizará al volver el internet");
        setPayingInvoice(null);
        return;
      }
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_URL}/supplier-payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || "Error registrando pago");
      toast.success("Pago registrado y descontado de tesorería");
      setPayingInvoice(null);
      await loadData(true);
    } catch (err: any) {
      toast.error(err.message || "No se pudo registrar el pago");
    } finally {
      setSaving(false);
    }
  };

  const handleCollectClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectingClient) return;
    const amount = Number(collectForm.amount);
    if (!(amount > 0)) return toast.error("Monto inválido");
    setSaving(true);
    const body = {
      amount,
      method: collectForm.method,
      treasuryAccountId: collectForm.treasuryAccountId || undefined,
      notes: collectForm.notes.trim() || undefined,
      branchId: typeof window !== "undefined" ? localStorage.getItem("currentBranchId") || undefined : undefined,
    };

    try {
      if (!navigator.onLine) {
        await enqueueOfflineAction("GENERIC_REQUEST", { path: `/clients/${collectingClient.id}/payment`, method: "POST", body });
        toast.success("Abono guardado offline · se sincronizará al volver el internet");
        setCollectingClient(null);
        return;
      }
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_URL}/clients/${collectingClient.id}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || "Error registrando abono");
      toast.success("Abono recibido y sumado a caja/banco");
      setCollectingClient(null);
      await loadData(true);
    } catch (err: any) {
      toast.error(err.message || "No se pudo registrar el abono");
    } finally {
      setSaving(false);
    }
  };

  const summary = data?.summary || {};
  const accounts = data?.accounts || [];

  return (
    <div className="ui-page max-w-7xl w-full mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild className="rounded-xl">
            <Link href="/dashboard/contabilidad">
              <IconArrowLeft size={18} />
            </Link>
          </Button>
          <div>
            <h1 className="ui-page-title flex items-center gap-2">
              <IconScale size={24} className="text-primary" />
              Cuentas por pagar y por cobrar
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Controla facturas pendientes con proveedores y deudas de clientes conectadas directo a tus cajas y bancos.
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => loadData()} className="gap-1.5 rounded-xl">
          <IconRefresh size={15} /> Actualizar
        </Button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total por pagar (proveedores)</CardDescription>
            <CardTitle className="text-2xl font-black text-rose-600 tabular-nums">
              ${Number(summary.totalPayable || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {summary.payablesCount || 0} facturas pendientes
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Facturas vencidas (proveedores)</CardDescription>
            <CardTitle className="text-2xl font-black text-amber-600 tabular-nums">
              ${Number(summary.overduePayable || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Requieren prioridad de pago
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total por cobrar (clientes)</CardDescription>
            <CardTitle className="text-2xl font-black text-emerald-600 tabular-nums">
              ${Number(summary.totalReceivable || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {summary.receivablesCount || 0} clientes con saldo pendiente
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Morosidad clientes vencida</CardDescription>
            <CardTitle className="text-2xl font-black text-blue-600 tabular-nums">
              ${Number(summary.overdueReceivable || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Préstamos activos: ${Number(summary.activeLoansTotal || 0).toFixed(2)}
          </CardContent>
        </Card>
      </div>

      {loading ? (
        <div className="py-16 flex justify-center">
          <IconLoader2 className="animate-spin text-primary" size={28} />
        </div>
      ) : (
        <Tabs defaultValue="cxp" className="w-full space-y-4">
          <TabsList>
            <TabsTrigger value="cxp" className="gap-1.5">
              <IconTruckDelivery size={16} /> Por pagar (Proveedores)
            </TabsTrigger>
            <TabsTrigger value="cxc" className="gap-1.5">
              <IconUsers size={16} /> Por cobrar (Clientes)
            </TabsTrigger>
          </TabsList>

          <TabsContent value="cxp">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Facturas pendientes a proveedores</CardTitle>
                <CardDescription>Al pagar desde aquí, el saldo baja automáticamente de la caja o banco elegido sin inflar gastos duplicados.</CardDescription>
              </CardHeader>
              <CardContent>
                {(data?.payables || []).length === 0 ? (
                  <EmptyState
                    icon={<IconCheck size={22} className="text-emerald-600" />}
                    title="Estás al día con tus proveedores"
                    description="No tienes facturas pendientes ni vencidas por pagar en este momento."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/40 text-xs text-muted-foreground border-b">
                        <tr>
                          <th className="py-2.5 px-3 text-left">Proveedor</th>
                          <th className="py-2.5 px-3 text-left">Orden / Factura</th>
                          <th className="py-2.5 px-3 text-left">Vence</th>
                          <th className="py-2.5 px-3 text-right">Total</th>
                          <th className="py-2.5 px-3 text-right">Saldo pendiente</th>
                          <th className="py-2.5 px-3 text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {data.payables.map((inv: any) => (
                          <tr key={inv.id} className="hover:bg-muted/20">
                            <td className="py-3 px-3 font-semibold">{inv.supplier?.name || "Proveedor"}</td>
                            <td className="py-3 px-3 text-xs text-muted-foreground">
                              {inv.invoiceNumber || inv.purchaseOrder?.number || inv.id.slice(-6).toUpperCase()}
                            </td>
                            <td className="py-3 px-3 text-xs">
                              {new Date(inv.dueDate).toLocaleDateString("es-VE")}
                              {inv.isOverdue && (
                                <Badge variant="destructive" className="ml-2 text-[10px]">
                                  +{inv.overdueDays}d vencida
                                </Badge>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right tabular-nums text-xs text-muted-foreground">
                              ${Number(inv.total || 0).toFixed(2)}
                            </td>
                            <td className="py-3 px-3 text-right font-bold tabular-nums text-rose-600">
                              ${Number(inv.balance || 0).toFixed(2)}
                            </td>
                            <td className="py-3 px-3 text-right">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 rounded-lg"
                                onClick={() => {
                                  setPayingInvoice(inv);
                                  setPayForm({
                                    amount: String(Number(inv.balance || 0).toFixed(2)),
                                    method: "TRANSFER",
                                    treasuryAccountId: accounts[0]?.id || "",
                                    reference: "",
                                  });
                                }}
                              >
                                Pagar
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="cxc">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Clientes con saldo pendiente (fiado / crédito)</CardTitle>
                <CardDescription>Al cobrar un abono, el dinero entra directamente a la cuenta de caja o banco que selecciones.</CardDescription>
              </CardHeader>
              <CardContent>
                {(data?.receivables || []).length === 0 ? (
                  <EmptyState
                    icon={<IconCheck size={22} className="text-emerald-600" />}
                    title="Sin saldos pendientes por cobrar"
                    description="Todos tus clientes están al día o no tienen compras a crédito abiertas."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/40 text-xs text-muted-foreground border-b">
                        <tr>
                          <th className="py-2.5 px-3 text-left">Cliente</th>
                          <th className="py-2.5 px-3 text-left">Cédula / RIF</th>
                          <th className="py-2.5 px-3 text-left">Próximo pago</th>
                          <th className="py-2.5 px-3 text-right">Límite</th>
                          <th className="py-2.5 px-3 text-right">Deuda actual</th>
                          <th className="py-2.5 px-3 text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {data.receivables.map((c: any) => (
                          <tr key={c.id} className="hover:bg-muted/20">
                            <td className="py-3 px-3 font-semibold">{c.name}</td>
                            <td className="py-3 px-3 text-xs text-muted-foreground">{c.documentId || "—"}</td>
                            <td className="py-3 px-3 text-xs">
                              {c.nextPaymentDate ? new Date(c.nextPaymentDate).toLocaleDateString("es-VE") : "Sin fecha"}
                              {c.isOverdue && (
                                <Badge variant="destructive" className="ml-2 text-[10px]">
                                  <IconAlertTriangle size={10} className="mr-1" /> +{c.overdueDays}d
                                </Badge>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right text-xs text-muted-foreground tabular-nums">
                              ${Number(c.creditLimit || 0).toFixed(2)}
                            </td>
                            <td className="py-3 px-3 text-right font-bold tabular-nums text-emerald-600">
                              ${Number(c.currentDebt || 0).toFixed(2)}
                            </td>
                            <td className="py-3 px-3 text-right">
                              <Button
                                size="sm"
                                className="h-8 rounded-lg"
                                onClick={() => {
                                  setCollectingClient(c);
                                  setCollectForm({
                                    amount: String(Number(c.currentDebt || 0).toFixed(2)),
                                    method: "CASH",
                                    treasuryAccountId: accounts[0]?.id || "",
                                    notes: "",
                                  });
                                }}
                              >
                                Cobrar abono
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      )}

      {/* Pay Supplier Modal */}
      <Dialog open={!!payingInvoice} onOpenChange={(o) => !o && setPayingInvoice(null)}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Pagar a proveedor</DialogTitle>
            <DialogDescription>
              {payingInvoice?.supplier?.name} · Saldo pendiente: ${Number(payingInvoice?.balance || 0).toFixed(2)} USD
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handlePaySupplier} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Monto a pagar (USD)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={payForm.amount}
                  onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Método</Label>
                <Select value={payForm.method} onValueChange={(v) => setPayForm({ ...payForm, method: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="TRANSFER">Transferencia</SelectItem>
                    <SelectItem value="PAGO_MOVIL">Pago Móvil</SelectItem>
                    <SelectItem value="CASH">Efectivo</SelectItem>
                    <SelectItem value="BINANCE">Binance / Zelle</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Cuenta de tesorería que paga</Label>
              <Select value={payForm.treasuryAccountId} onValueChange={(v) => setPayForm({ ...payForm, treasuryAccountId: v })}>
                <SelectTrigger><SelectValue placeholder="Automática por método" /></SelectTrigger>
                <SelectContent>
                  {accounts.map((a: any) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Referencia bancaria (opcional)</Label>
              <Input
                placeholder="Ej. 004921"
                value={payForm.reference}
                onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setPayingInvoice(null)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving ? <IconLoader2 className="animate-spin mr-1.5" size={16} /> : null}
                Confirmar pago
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Collect Client Debt Modal */}
      <Dialog open={!!collectingClient} onOpenChange={(o) => !o && setCollectingClient(null)}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Registrar abono de cliente</DialogTitle>
            <DialogDescription>
              {collectingClient?.name} · Deuda actual: ${Number(collectingClient?.currentDebt || 0).toFixed(2)} USD
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCollectClient} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Monto recibido (USD)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={collectForm.amount}
                  onChange={(e) => setCollectForm({ ...collectForm, amount: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Método</Label>
                <Select value={collectForm.method} onValueChange={(v) => setCollectForm({ ...collectForm, method: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CASH">Efectivo</SelectItem>
                    <SelectItem value="PAGO_MOVIL">Pago Móvil</SelectItem>
                    <SelectItem value="TRANSFER">Transferencia</SelectItem>
                    <SelectItem value="CARD">Punto de venta</SelectItem>
                    <SelectItem value="BINANCE">Binance / Zelle</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Cuenta donde ingresa el dinero</Label>
              <Select value={collectForm.treasuryAccountId} onValueChange={(v) => setCollectForm({ ...collectForm, treasuryAccountId: v })}>
                <SelectTrigger><SelectValue placeholder="Automática por método" /></SelectTrigger>
                <SelectContent>
                  {accounts.map((a: any) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Nota (opcional)</Label>
              <Input
                placeholder="Ej. Abono parcial quincena"
                value={collectForm.notes}
                onChange={(e) => setCollectForm({ ...collectForm, notes: e.target.value })}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setCollectingClient(null)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving ? <IconLoader2 className="animate-spin mr-1.5" size={16} /> : null}
                Confirmar cobro
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
