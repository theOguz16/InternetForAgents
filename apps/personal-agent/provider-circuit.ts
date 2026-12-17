type Outcome = "success" | "failure" | "unknown";
type Entry = { failures:number; until:number; probing:boolean };

// Personal süreci içinde paylaşılır. Süre dolunca ilk gerçek istek yoklama yapar.
export class ProviderCircuit {
  private entries = new Map<string, Entry>();
  constructor(private now:()=>number = Date.now) {}

  acquire(key:string) {
    const entry = this.entries.get(key) ?? { failures:0, until:0, probing:false };
    if (entry.probing || this.now() < entry.until) return;
    const probe = entry.until !== 0;
    entry.probing = probe;
    this.entries.set(key,entry);
    return (outcome:Outcome) => {
      // Devre açılmadan önce başlamış çağrılar yeni durumu değiştiremez.
      if (this.entries.get(key) !== entry) return;
      if (outcome === "success") {
        entry.failures = 0;
        entry.until = 0;
        entry.probing = false;
      } else if (probe || (outcome === "failure" && ++entry.failures >= 3)) {
        this.entries.set(key,{failures:0,until:this.now()+60_000,probing:false});
      }
    };
  }
}
