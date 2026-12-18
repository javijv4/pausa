"""Generate Pathways puzzles (connect matching dots, fill every square).

Each puzzle is checked with a solver so it has exactly one solution.
Usage:  python3 tools/make_pathways.py [count_per_size] > games/pathways-puzzles.js
"""
import random, sys, json, time

LETTERS = 'ABCDEFGHIJ'

def neighbors_table(n):
    nb = []
    for i in range(n * n):
        r, c = divmod(i, n)
        lst = []
        if r > 0: lst.append(i - n)
        if r < n - 1: lst.append(i + n)
        if c > 0: lst.append(i - 1)
        if c < n - 1: lst.append(i + 1)
        nb.append(lst)
    return nb

def random_hamiltonian_path(n, nb, rng):
    path = []
    for r in range(n):
        row = [r * n + c for c in range(n)]
        path += row if r % 2 == 0 else row[::-1]
    for _ in range(n * n * 30):
        if rng.random() < 0.5:
            path.reverse()
        end = path[0]
        nxt = rng.choice(nb[end])
        if nxt == path[1]:
            continue
        i = path.index(nxt)
        path = path[:i][::-1] + path[i:]
    return path

def cut_path(path, k, rng, min_len=3):
    L = len(path)
    for _ in range(200):
        cuts = sorted(rng.sample(range(min_len, L - min_len + 1), k - 1))
        bounds = [0] + cuts + [L]
        if all(bounds[i + 1] - bounds[i] >= min_len for i in range(k)):
            return [path[bounds[i]:bounds[i + 1]] for i in range(k)]
    return None

class Budget(Exception):
    pass

def count_solutions(n, nb, ends, limit=2, budget=60000):
    """ends: list of (a, b). Counts fill-everything solutions, up to `limit`."""
    N = n * n
    k = len(ends)
    grid = [-1] * N
    head = [a for a, b in ends]
    target = [b for a, b in ends]
    done = [False] * k
    for c, (a, b) in enumerate(ends):
        grid[a] = c
        grid[b] = c
    nodes = [0]

    def ok():
        # Special cells that can still act as a path neighbour of an empty cell
        live = set()
        for c in range(k):
            if not done[c]:
                live.add(head[c]); live.add(target[c])
        # every empty cell needs >= 2 usable neighbours
        for i in range(N):
            if grid[i] == -1:
                cnt = 0
                for j in nb[i]:
                    if grid[j] == -1 or j in live:
                        cnt += 1
                if cnt < 2:
                    return False
        # components of empty cells
        comp = [-1] * N
        cid = 0
        for i in range(N):
            if grid[i] == -1 and comp[i] == -1:
                stack = [i]; comp[i] = cid
                while stack:
                    x = stack.pop()
                    for y in nb[x]:
                        if grid[y] == -1 and comp[y] == -1:
                            comp[y] = cid; stack.append(y)
                cid += 1
        served = [False] * cid
        for c in range(k):
            if done[c]:
                continue
            h, t = head[c], target[c]
            if t in nb[h]:
                hc = {comp[j] for j in nb[h] if grid[j] == -1}
                tc = {comp[j] for j in nb[t] if grid[j] == -1}
                for x in hc & tc:
                    served[x] = True
                continue
            hc = {comp[j] for j in nb[h] if grid[j] == -1}
            tc = {comp[j] for j in nb[t] if grid[j] == -1}
            common = hc & tc
            if not common:
                return False
            for x in common:
                served[x] = True
        return all(served)

    def rec():
        nodes[0] += 1
        if nodes[0] > budget:
            raise Budget()
        best, best_moves = -1, None
        for c in range(k):
            if done[c]:
                continue
            h = head[c]
            moves = [j for j in nb[h] if grid[j] == -1 or j == target[c]]
            if not moves:
                return 0
            if best_moves is None or len(moves) < len(best_moves):
                best, best_moves = c, moves
        if best == -1:
            return 1 if all(g != -1 for g in grid) else 0
        c = best
        total = 0
        prev = head[c]
        for m in best_moves:
            if m == target[c]:
                done[c] = True
                if ok():
                    total += rec()
                done[c] = False
            else:
                grid[m] = c
                head[c] = m
                if ok():
                    total += rec()
                head[c] = prev
                grid[m] = -1
            if total >= limit:
                return total
        return total

    if not ok():
        return 0
    return rec()

def make_puzzle(n, k, rng, nb):
    while True:
        path = random_hamiltonian_path(n, nb, rng)
        paths = cut_path(path, k, rng)
        if not paths:
            continue
        ends = [(p[0], p[-1]) for p in paths]
        try:
            if count_solutions(n, nb, ends, budget=20000) != 1:
                continue
        except Budget:
            continue
        rng.shuffle(ends)
        s = ['.'] * (n * n)
        for c, (a, b) in enumerate(ends):
            s[a] = s[b] = LETTERS[c]
        return ''.join(s)

SIZES = {5: (4, 5), 6: (5, 6), 7: (6, 8), 8: (10, 10)}

def _worker(args):
    n, seed = args
    rng = random.Random(seed)
    kmin, kmax = SIZES[n]
    return make_puzzle(n, rng.randint(kmin, kmax), rng, neighbors_table(n))

def main():
    from multiprocessing import Pool, cpu_count
    count = int(sys.argv[1]) if len(sys.argv) > 1 else 40
    base = random.Random().randrange(10**9)
    out = {}
    for n in SIZES:
        seen, lst = set(), []
        t0 = time.time()
        jobs = ((n, base + n * 10**6 + i) for i in range(10**6))
        pool = Pool(max(1, cpu_count() - 1))
        try:
            for p in pool.imap_unordered(_worker, jobs, chunksize=1):
                if p not in seen:
                    seen.add(p); lst.append(p)
                    if n >= 8:
                        print(f'  {n}x{n}: {len(lst)}/{count}', file=sys.stderr, flush=True)
                if len(lst) >= count:
                    break
        finally:
            pool.terminate()   # drop the queued jobs for this size
        out[n] = lst
        print(f'{n}x{n}: {len(lst)} puzzles in {time.time() - t0:.1f}s', file=sys.stderr, flush=True)
    print('// Generated by tools/make_pathways.py. Each puzzle has exactly one solution.')
    print('// Format: n*n characters, row by row. "." = empty, same letter = a pair of dots.')
    print('window.PATHWAYS_PUZZLES = ' + json.dumps(out) + ';')

if __name__ == '__main__':
    main()
