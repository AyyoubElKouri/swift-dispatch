"use client"

import { Languages } from "lucide-react"
import { useI18n, type Locale } from "@/lib/i18n"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

const labels: Record<Locale, string> = {
  fr: "Français",
  en: "English",
  ar: "العربية",
}

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n()
  return (
    <div className="flex items-center gap-1.5">
      <Languages className="size-4 text-muted-foreground" aria-hidden />
      <Select value={locale} onValueChange={(v) => v && setLocale(v as Locale)}>
        <SelectTrigger
          aria-label={t("header.language")}
          className="h-9 w-[118px] text-xs"
        >
          <SelectValue>{labels[locale]}</SelectValue>
        </SelectTrigger>
        <SelectContent align="end">
          <SelectItem value="fr">Français</SelectItem>
          <SelectItem value="en">English</SelectItem>
          <SelectItem value="ar">العربية</SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}
