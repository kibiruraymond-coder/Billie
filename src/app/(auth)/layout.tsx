export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="text-3xl font-bold text-teal-700">Billie</div>
          <div className="text-sm text-slate-500">Point of sale for your shop</div>
        </div>
        {children}
      </div>
    </main>
  );
}
