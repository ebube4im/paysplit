export function triggerLabel(trigger: string): string {
  switch (trigger) {
    case "automatic":
      return "Automatic split";
    case "manual":
      return "Run Now split";
    case "admin_payin":
      return "Admin test pay-in split";
    default:
      return "Split";
  }
}
