export function DbError({ message }: { message: string }) {
  return (
    <main className="wrap">
      <h1>Almost there</h1>
      <p className="msg err">Can&apos;t reach the database: {message}</p>
      <p>
        Add <code>MONGODB_URI</code> in Vercel → Project → Settings → Environment Variables, allow access from anywhere
        (<code>0.0.0.0/0</code>) in MongoDB Atlas → Network Access, then redeploy. Step 2 of the README walks through it.
      </p>
    </main>
  );
}
