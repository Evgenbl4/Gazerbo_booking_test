"use client";

export default function ProfilePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-green-50 p-6">
      <div className="w-full max-w-md rounded-3xl bg-white p-8 text-center shadow-lg">
        <div className="text-6xl">✅</div>

        <h1 className="mt-5 text-2xl font-bold text-green-900">
          Тест профиля MAX
        </h1>

        <p className="mt-4 text-base text-slate-700">
          Если вы видите этот экран, значит MAX успешно открывает страницу
          /profile.
        </p>

        <p className="mt-5 text-sm text-slate-500">
          Проверка маршрутизации завершена.
        </p>

        <a
          href="/"
          className="mt-7 block w-full rounded-xl bg-green-800 py-3 font-bold text-white"
        >
          Вернуться к бронированию
        </a>
      </div>
    </main>
  );
}
