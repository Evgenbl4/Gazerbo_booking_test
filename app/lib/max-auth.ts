import "server-only";

import crypto from "crypto";

export type MaxUser = {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
};

export function validateMaxInitData(
  initData: string
): MaxUser {
  const botToken = process.env.MAX_BOT_TOKEN;

  if (!botToken) {
    throw new Error("Не настроен MAX_BOT_TOKEN");
  }

  if (!initData || typeof initData !== "string") {
    throw new Error("Отсутствуют данные авторизации MAX");
  }

  const params = new URLSearchParams(initData);

  // Проверяем отсутствие повторяющихся параметров
  const keys = Array.from(params.keys());

  if (new Set(keys).size !== keys.length) {
    throw new Error("Обнаружены повторяющиеся параметры MAX");
  }

  const receivedHash = params.get("hash");
  const authDate = params.get("auth_date");
  const userData = params.get("user");

  if (!receivedHash || !authDate || !userData) {
    throw new Error("Некорректные данные авторизации MAX");
  }

  // Проверяем формат HEX-подписи
  if (!/^[a-fA-F0-9]{64}$/.test(receivedHash)) {
    throw new Error("Некорректная подпись MAX");
  }

  // Проверяем срок действия авторизации
  const authTimestamp = Number(authDate);

  if (
    !Number.isSafeInteger(authTimestamp) ||
    authTimestamp <= 0
  ) {
    throw new Error("Некорректная дата авторизации MAX");
  }

  const currentTimestamp = Math.floor(Date.now() / 1000);

  if (
    authTimestamp > currentTimestamp + 60 ||
    currentTimestamp - authTimestamp > 3600
  ) {
    throw new Error("Срок действия авторизации MAX истёк");
  }

  // Формируем строку для проверки подписи
  const dataCheckString = Array.from(params.entries())
    .filter(([key]) => key !== "hash")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  // Получаем секретный ключ MAX
  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();

  // Вычисляем ожидаемую подпись
  const calculatedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  // Сравниваем подписи безопасным способом
  const receivedBuffer = Buffer.from(receivedHash, "hex");
  const calculatedBuffer = Buffer.from(calculatedHash, "hex");

  if (
    receivedBuffer.length !== calculatedBuffer.length ||
    !crypto.timingSafeEqual(receivedBuffer, calculatedBuffer)
  ) {
    throw new Error("Подпись MAX недействительна");
  }

  // Получаем подтверждённые данные пользователя
  let user: MaxUser;

  try {
    user = JSON.parse(userData);
  } catch {
    throw new Error("Не удалось прочитать данные пользователя MAX");
  }

  if (
    !user ||
    typeof user !== "object" ||
    !Number.isSafeInteger(user.id) ||
    user.id <= 0
  ) {
    throw new Error("Некорректный MAX ID пользователя");
  }

  return user;
}
