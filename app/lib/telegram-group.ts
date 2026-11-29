import "server-only";

type TelegramChatMember = {
  status: string;
  is_member?: boolean;
};

export async function checkTelegramGroupMembership(
  telegramId: number
): Promise<boolean> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const groupId = process.env.TELEGRAM_GROUP_ID;

  if (!botToken || !groupId) {
    throw new Error("Не настроены параметры Telegram-группы");
  }

  const response = await fetch(
    `https://api.telegram.org/bot${botToken}/getChatMember`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        chat_id: groupId,
        user_id: telegramId,
      }),
      cache: "no-store",
    }
  );

  if (!response.ok) {
    throw new Error("Не удалось проверить членство в Telegram-группе");
  }

  const result = await response.json();

  if (!result.ok || !result.result) {
    throw new Error("Telegram не смог проверить участника группы");
  }

  const member = result.result as TelegramChatMember;

  if (
    member.status === "creator" ||
    member.status === "administrator" ||
    member.status === "member"
  ) {
    return true;
  }

  if (member.status === "restricted" && member.is_member === true) {
    return true;
  }

  return false;
}