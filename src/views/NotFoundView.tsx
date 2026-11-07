import { Link } from 'react-router';

export default function NotFoundView() {
  return (
    <p>
      There’s nothing at this address. <Link to="/">Back to the library</Link>
    </p>
  );
}
