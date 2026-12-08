import Link from "next/link";

export default function NotFound() {
  return (
    <div className="error" role="alert">
      <strong>Page not found</strong>
      <p>That address does not match a page here. League and gameweek numbers in the address must be whole numbers.</p>
      <p className="error-actions"><Link className="btn" href="/">Go to the start page</Link></p>
    </div>
  );
}
