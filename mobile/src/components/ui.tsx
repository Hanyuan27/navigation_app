// Small UI kit: text, screens, cards, buttons, chips, banners, fields and
// switches. Touch targets are at least 40 pt (most 48+), every control has a
// role and a label, and sizes follow the larger-text setting.

import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme";
import Icon, { type IconName } from "./Icon";

type Weight = "400" | "500" | "600" | "700" | "800";

interface TxtProps extends TextProps {
  size?: number;
  weight?: Weight;
  color?: string;
  muted?: boolean;
  center?: boolean;
  style?: StyleProp<TextStyle>;
  children?: ReactNode;
}

export function Txt({ size = 16, weight = "400", color, muted, center, style, children, ...rest }: TxtProps) {
  const t = useTheme();
  const fontSize = t.fs(size);
  return (
    <Text
      {...rest}
      style={[
        {
          fontSize,
          lineHeight: Math.round(fontSize * 1.38),
          fontWeight: weight,
          color: color ?? (muted ? t.c.muted : t.c.ink),
        },
        center ? { textAlign: "center" } : null,
        style,
      ]}
    >
      {children}
    </Text>
  );
}

/** A tab page: a large title (the tab bar has no header) over scrolling content. */
export function TabScreen({
  title,
  kicker,
  right,
  children,
  scroll = true,
}: {
  title: string;
  kicker?: string;
  right?: ReactNode;
  children: ReactNode;
  scroll?: boolean;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: t.c.canvas }}>
      <View
        style={{
          paddingTop: insets.top + 10,
          paddingHorizontal: 20,
          paddingBottom: 10,
          flexDirection: "row",
          alignItems: "flex-end",
          gap: 12,
        }}
      >
        <View style={{ flex: 1 }}>
          {kicker ? (
            <Txt size={13} weight="700" color={t.c.brand} style={{ letterSpacing: 0.4 }}>
              {kicker}
            </Txt>
          ) : null}
          <Txt size={28} weight="800" accessibilityRole="header">
            {title}
          </Txt>
        </View>
        {right}
      </View>
      {scroll ? (
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 28, gap: 16 }}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
        >
          {children}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>{children}</View>
      )}
    </View>
  );
}

/** A pushed page (it has the navigation header): scrolling content and an optional fixed footer. */
export function Page({ children, footer, scroll = true }: { children: ReactNode; footer?: ReactNode; scroll?: boolean }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: t.c.canvas }}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: footer ? 24 : 24 + insets.bottom }}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
        >
          {children}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>{children}</View>
      )}
      {footer ? (
        <View
          style={{
            paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: 12 + insets.bottom,
            borderTopWidth: 1,
            borderColor: t.c.line,
            backgroundColor: t.c.surface,
            gap: 10,
          }}
        >
          {footer}
        </View>
      ) : null}
    </View>
  );
}

export function Card({
  children,
  tone = "plain",
  style,
}: {
  children: ReactNode;
  tone?: "plain" | "violet" | "teal" | "brand" | "soft";
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const colors = {
    plain: { backgroundColor: t.c.surface, borderColor: t.c.line },
    violet: { backgroundColor: t.c.violetSoft, borderColor: t.c.violetLine },
    teal: { backgroundColor: t.c.tealSoft, borderColor: t.c.tealLine },
    brand: { backgroundColor: t.c.brand, borderColor: t.c.brand },
    soft: { backgroundColor: t.c.brandSoft, borderColor: t.c.brandSoft },
  }[tone];
  return <View style={[{ borderRadius: t.radius, borderWidth: 1, padding: 16, gap: 10 }, colors, style]}>{children}</View>;
}

export function Row({ children, gap = 10, wrap, style }: { children: ReactNode; gap?: number; wrap?: boolean; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: "row", alignItems: "center", gap, flexWrap: wrap ? "wrap" : "nowrap" }, style]}>{children}</View>;
}

export function SectionTitle({ children, right }: { children: string; right?: ReactNode }) {
  const t = useTheme();
  return (
    <Row style={{ justifyContent: "space-between", marginTop: 4 }}>
      <Txt size={18} weight="700" accessibilityRole="header" color={t.c.ink}>
        {children}
      </Txt>
      {right}
    </Row>
  );
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "violet" | "teal";

export function Button({
  title,
  icon,
  onPress,
  variant = "primary",
  disabled,
  busy,
  small,
  flex,
  style,
  accessibilityLabel,
  accessibilityHint,
}: {
  title: string;
  icon?: IconName;
  onPress?: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  busy?: boolean;
  small?: boolean;
  flex?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}) {
  const t = useTheme();
  const colors = {
    primary: { bg: t.c.brand, fg: t.c.onBrand, border: t.c.brand },
    secondary: { bg: t.c.surface, fg: t.c.ink, border: t.c.lineStrong },
    ghost: { bg: "transparent", fg: t.c.brand, border: "transparent" },
    danger: { bg: t.c.surface, fg: t.c.redInk, border: t.c.redLine },
    violet: { bg: t.c.violet, fg: "#ffffff", border: t.c.violet },
    teal: { bg: t.c.teal, fg: "#ffffff", border: t.c.teal },
  }[variant];
  const off = !!disabled || !!busy;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: off, busy: !!busy }}
      style={({ pressed }) => [
        {
          minHeight: small ? 40 : 50,
          paddingHorizontal: small ? 12 : 18,
          borderRadius: small ? 10 : 12,
          borderWidth: 1,
          backgroundColor: colors.bg,
          borderColor: colors.border,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          opacity: off ? 0.5 : pressed ? 0.82 : 1,
        },
        flex ? { flex: 1 } : null,
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={colors.fg} size="small" />
      ) : icon ? (
        <Icon name={icon} size={small ? 18 : 20} color={colors.fg} />
      ) : null}
      <Txt size={small ? 14 : 16} weight="600" color={colors.fg} numberOfLines={1}>
        {title}
      </Txt>
    </Pressable>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
  active,
  size = 44,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  active?: boolean;
  size?: number;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active }}
      hitSlop={6}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: active ? t.c.brand : t.c.surface,
        borderWidth: 1,
        borderColor: active ? t.c.brand : t.c.lineStrong,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Icon name={icon} size={20} color={active ? t.c.onBrand : t.c.ink2} />
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  icon,
  tone = "brand",
  accessibilityLabel,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
  tone?: "brand" | "violet" | "teal";
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const on =
    tone === "violet"
      ? { bg: t.c.violet, fg: "#ffffff", border: t.c.violet }
      : tone === "teal"
        ? { bg: t.c.teal, fg: "#ffffff", border: t.c.teal }
        : { bg: t.c.brand, fg: t.c.onBrand, border: t.c.brand };
  const off =
    tone === "violet"
      ? { bg: t.c.violetSoft, fg: t.c.violet, border: t.c.violetLine }
      : tone === "teal"
        ? { bg: t.c.tealSoft, fg: t.c.tealInk, border: t.c.tealLine }
        : { bg: t.c.surface, fg: t.c.ink2, border: t.c.lineStrong };
  const c = selected ? on : off;
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: !!selected }}
      style={({ pressed }) => ({
        minHeight: 40,
        paddingHorizontal: 14,
        borderRadius: 999,
        borderWidth: 1,
        backgroundColor: c.bg,
        borderColor: c.border,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      {icon ? <Icon name={icon} size={16} color={c.fg} /> : null}
      <Txt size={14} weight="600" color={c.fg}>
        {label}
      </Txt>
    </Pressable>
  );
}

export type Tone = "info" | "warn" | "error" | "success" | "violet" | "teal";

export function Banner({
  tone = "info",
  title,
  children,
  action,
  icon,
}: {
  tone?: Tone;
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
  icon?: IconName;
}) {
  const t = useTheme();
  const [bg, border, fg, glyph] = {
    info: [t.c.skySoft, t.c.skyLine, t.c.sky, "info"],
    warn: [t.c.amberSoft, t.c.amberLine, t.c.amber, "alert"],
    error: [t.c.redSoft, t.c.redLine, t.c.redInk, "alert"],
    success: [t.c.greenSoft, t.c.greenLine, t.c.greenInk, "check"],
    violet: [t.c.violetSoft, t.c.violetLine, t.c.violet, "calendar"],
    teal: [t.c.tealSoft, t.c.tealLine, t.c.tealInk, "user"],
  }[tone] as [string, string, string, IconName];
  return (
    <View
      accessibilityRole={tone === "error" ? "alert" : undefined}
      accessibilityLiveRegion={tone === "error" ? "assertive" : "polite"}
      style={{ flexDirection: "row", gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, backgroundColor: bg, borderColor: border }}
    >
      <View style={{ paddingTop: 1 }}>
        <Icon name={icon ?? glyph} size={20} color={fg} />
      </View>
      <View style={{ flex: 1, gap: 6 }}>
        {title ? (
          <Txt weight="700" color={fg}>
            {title}
          </Txt>
        ) : null}
        {typeof children === "string" ? (
          <Txt size={14} color={t.c.ink2}>
            {children}
          </Txt>
        ) : (
          children
        )}
        {action}
      </View>
    </View>
  );
}

export function TextField({
  label,
  hint,
  error,
  style,
  ...input
}: Omit<TextInputProps, "style"> & { label?: string; hint?: string | null; error?: string | null; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View style={[{ gap: 6 }, style]}>
      {label ? (
        <Txt size={14} weight="600" color={t.c.ink2}>
          {label}
        </Txt>
      ) : null}
      <TextInput
        placeholderTextColor={t.c.muted}
        accessibilityLabel={label ?? input.placeholder}
        {...input}
        style={{
          minHeight: 50,
          borderWidth: 1,
          borderColor: error ? t.c.red : t.c.lineStrong,
          borderRadius: 12,
          paddingHorizontal: 14,
          paddingVertical: 10,
          fontSize: t.fs(17),
          color: t.c.ink,
          backgroundColor: t.c.surface,
        }}
      />
      {error ? (
        <Txt size={13} color={t.c.redInk}>
          {error}
        </Txt>
      ) : hint ? (
        <Txt size={13} muted>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

export function IconBubble({ name, tone = "brand", size = 40 }: { name: IconName; tone?: "brand" | "violet" | "teal" | "green" | "red"; size?: number }) {
  const t = useTheme();
  const [bg, fg] = {
    brand: [t.c.brandSoft, t.c.brand],
    violet: [t.c.violetSoft, t.c.violet],
    teal: [t.c.tealSoft, t.c.tealInk],
    green: [t.c.greenSoft, t.c.greenInk],
    red: [t.c.redSoft, t.c.redInk],
  }[tone];
  return (
    <View style={{ width: size, height: size, borderRadius: size / 3.2, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}>
      <Icon name={name} size={Math.round(size * 0.5)} color={fg} />
    </View>
  );
}

export function SwitchRow({
  label,
  description,
  value,
  onValueChange,
  icon,
}: {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  icon?: IconName;
}) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 }}>
      {icon ? <IconBubble name={icon} size={36} /> : null}
      <View style={{ flex: 1 }}>
        <Txt weight="600">{label}</Txt>
        {description ? (
          <Txt size={13} muted>
            {description}
          </Txt>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        accessibilityLabel={label}
        trackColor={{ true: t.c.brand, false: t.c.lineStrong }}
        thumbColor="#ffffff"
      />
    </View>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; icon?: IconName }[];
  onChange: (value: T) => void;
}) {
  const t = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      style={{ flexDirection: "row", backgroundColor: t.c.line, borderRadius: 12, padding: 3, gap: 3 }}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.label}
            style={{
              flex: 1,
              minHeight: 40,
              borderRadius: 10,
              backgroundColor: on ? t.c.surface : "transparent",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            {o.icon ? <Icon name={o.icon} size={17} color={on ? t.c.brand : t.c.ink2} /> : null}
            <Txt size={14} weight={on ? "700" : "500"} color={on ? t.c.brand : t.c.ink2}>
              {o.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A tappable row: icon, title, subtitle and a chevron. */
export function ListRow({
  icon,
  tone,
  title,
  subtitle,
  right,
  onPress,
  accessibilityLabel,
}: {
  icon?: IconName;
  tone?: "brand" | "violet" | "teal" | "green" | "red";
  title: string;
  subtitle?: string | null;
  right?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const body = (
    <>
      {icon ? <IconBubble name={icon} tone={tone} /> : null}
      <View style={{ flex: 1 }}>
        <Txt weight="600">{title}</Txt>
        {subtitle ? (
          <Txt size={14} muted>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {right ?? (onPress ? <Icon name="forward" size={18} color={t.c.muted} /> : null)}
    </>
  );
  const style = { flexDirection: "row" as const, alignItems: "center" as const, gap: 12, minHeight: 56, paddingVertical: 6 };
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (subtitle ? `${title}, ${subtitle}` : title)}
      style={({ pressed }) => [style, { opacity: pressed ? 0.7 : 1 }]}
    >
      {body}
    </Pressable>
  );
}

export function Divider() {
  const t = useTheme();
  return <View style={{ height: 1, backgroundColor: t.c.line }} />;
}

export function Badge({ label, tone = "brand", icon }: { label: string; tone?: "brand" | "violet" | "teal" | "green" | "amber" | "muted"; icon?: IconName }) {
  const t = useTheme();
  const [bg, fg] = {
    brand: [t.c.brandSoft, t.c.brand],
    violet: [t.c.violetSoft, t.c.violet],
    teal: [t.c.tealSoft, t.c.tealInk],
    green: [t.c.greenSoft, t.c.greenInk],
    amber: [t.c.amberSoft, t.c.amber],
    muted: [t.c.surface2, t.c.ink2],
  }[tone];
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: bg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, alignSelf: "flex-start" }}>
      {icon ? <Icon name={icon} size={14} color={fg} /> : null}
      <Txt size={12} weight="700" color={fg}>
        {label}
      </Txt>
    </View>
  );
}
