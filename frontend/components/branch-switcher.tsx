"use client";
import * as React from "react";
import { API_URL } from "@/lib/constants"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { IconMapPin } from "@tabler/icons-react";

export function BranchSwitcher({ disabled }: { disabled?: boolean }) {
  const [mounted, setMounted] = React.useState(false);
  const [branches, setBranches] = React.useState<any[]>([]);
  const [selectedBranch, setSelectedBranch] = React.useState<string>("");
  const API = API_URL;

  React.useEffect(() => {
    setMounted(true);
    const fetchBranches = async () => {
      try {
        const res = await fetch(`${API}/branches`, {
          headers: { "Authorization": `Bearer ${localStorage.getItem("token")}` }
        });
        if (res.ok) {
          const data = await res.json();
          const userStr = localStorage.getItem("user");
          const user = userStr ? JSON.parse(userStr) : null;
          const isAdmin = user?.role === "ownerpos" || user?.role === "admin";
          
          let filteredBranches = data;
          if (!isAdmin && user?.branchIds && user.branchIds.length > 0) {
            filteredBranches = data.filter((b: any) => user.branchIds.includes(b.id));
          }
          
          setBranches(filteredBranches);
          
          // Load selected branch from local storage or pick main
          const savedBranchId = localStorage.getItem("currentBranchId");
          if (savedBranchId && filteredBranches.some((b: any) => b.id === savedBranchId)) {
            setSelectedBranch(savedBranchId);
          } else if (filteredBranches.length > 0) {
            const main = filteredBranches.find((b: any) => b.isMain) || filteredBranches[0];
            setSelectedBranch(main.id);
            localStorage.setItem("currentBranchId", main.id);
          }
        }
      } catch (error) {
        console.error("Error fetching branches:", error);
      }
    };
    fetchBranches();

    // Listen for branch updates to refresh the list automatically
    window.addEventListener("branchUpdated", fetchBranches);
    return () => window.removeEventListener("branchUpdated", fetchBranches);
  }, [API]);

  const handleBranchChange = (value: string) => {
    setSelectedBranch(value);
    localStorage.setItem("currentBranchId", value);
    // Reload page to refresh all data with branch context
    window.location.reload();
  };

  if (!mounted || branches.length === 0) return null;

  return (
    <div className={disabled ? "opacity-60 grayscale" : undefined}>
      <Select value={selectedBranch} onValueChange={handleBranchChange} disabled={disabled}>
        <SelectTrigger className="h-8 sm:h-9 w-[136px] sm:w-[188px] gap-1.5 sm:gap-2 rounded-md border border-border/40 bg-muted/20 dark:bg-muted/20 hover:bg-muted/40 dark:hover:bg-muted/40 px-2.5 sm:px-3 py-0 data-[size=default]:h-8 sm:data-[size=default]:h-9 text-[11px] sm:text-xs font-semibold text-foreground shadow-none focus-visible:ring-1 focus-visible:ring-ring/40">
          <span className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
            <IconMapPin size={14} className="shrink-0 text-muted-foreground" />
            <span className="truncate">
              <SelectValue placeholder="Seleccionar sucursal" />
            </span>
          </span>
        </SelectTrigger>
        <SelectContent className="rounded-xl border border-border bg-popover shadow-xl">
          {branches.map((b, index) => (
            <SelectItem key={b.id || `branch-${index}-${b.name}`} value={b.id || `branch-${index}`} className="text-xs font-semibold cursor-pointer">
              {b.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
