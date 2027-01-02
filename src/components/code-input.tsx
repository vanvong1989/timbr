import { View, Text, TextInput } from "react-native";
import React, { useState } from "react";

type CodeInputProps = {
  value: string;
  onChangeText: (code: string) => void;
  onComplete?: (code: string) => void;
};

const LENGTH = 6;

export function CodeInput({ value, onChangeText, onComplete }: CodeInputProps) {
  const [focused, setFocused] = useState(true);

  const handleChange = (text: string) => {
    const digits = text.replace(/\D/g, "").slice(0, LENGTH);
    onChangeText(digits);
    if (digits.length === LENGTH) onComplete?.(digits);
  };
  return (
    <View className="flex-row gap-2">
      {Array.from({ length: LENGTH }, (_, i) => {
        const active = focused && i === Math.min(value.length, LENGTH - 1);
        return (
          <View
            key={i}
            className={`h-[58px] flex-1 items-center justify-center rounded-button bg-card ${
              active ? "border-2 border-accent" : "border border-line"
            }`}
          >
            <Text className="text-2xl font-bold text-ink">
              {value[i] ?? ""}
            </Text>
          </View>
        );
      })}
         <TextInput
        value={value}
        onChangeText={handleChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={LENGTH}
        autoFocus
        caretHidden
        accessibilityLabel="6-digit code"
        className="absolute inset-0 opacity-0"
      />
    </View>
  );
}
