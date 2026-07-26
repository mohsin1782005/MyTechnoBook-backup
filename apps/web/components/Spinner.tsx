import { Loader2 } from "lucide-react";

export default function Spinner({
  label,
  className = "",
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div className={`flex items-center justify-center gap-2 text-muted-text ${className}`}>
      <Loader2 className="h-5 w-5 animate-spin text-teal" />
      {label && <span className="text-sm">{label}</span>}
    </div>
  );
}
