#!/usr/bin/env python3
"""
Puts the BAUET ICT Club website + API on the free server, with Docker.

Run this ONLY after get_server.py has actually created the server (server-ip.txt
must exist — python3 get_server.py status tells you). It needs: the SSH key from
settings.ini, and rsync + ssh on this computer (already there on Linux and Mac;
on Windows, run this from WSL or Git Bash).

    python3 deploy_app.py open-ports       # one-time: open ports 80 and 443 in the cloud firewall
    python3 deploy_app.py             # build and (re)start the app on the server
    python3 deploy_app.py logs        # see what the app is printing on the server
    python3 deploy_app.py shell       # an SSH prompt on the server

Secrets (DATABASE_URL, JWT_SECRET, API keys...) are read from the repository's own
.env file and sent straight to the server over SSH — you never type them twice.
"""
import pathlib
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parent
IP_FILE = HERE / "server-ip.txt"
ENV_FILE = REPO / ".env"
REMOTE_DIR = "~/bauet-ict-club"
IMAGE_NAME = "bauet-ict-club"
CONTAINER_NAME = "bauet-ict-club"
APP_PORT = 5000  # what the Dockerfile EXPOSEs; mapped to the server's port 80

# the same files .gitignore already keeps out of the repository, skipped here too:
# there is no reason to copy them to the server, and .env goes over separately (see below)
RSYNC_EXCLUDES = [
    ".git", "node_modules", "client/node_modules", "server/node_modules", "app",
    "client/dist", "server/uploads", ".env", "Oracle-Free-Server-Guide",
    "*.log", ".DS_Store", "__pycache__",
]


def fail(message):
    print(message, file=sys.stderr)
    sys.exit(1)


def read_ip():
    if not IP_FILE.exists():
        fail(f"{IP_FILE.name} does not exist yet: the server has not been created. "
             "Run 'python3 get_server.py status' in this folder to check, or "
             "'python3 get_server.py start' to keep trying.")
    return IP_FILE.read_text(encoding="utf-8").strip()


def ssh_key_path():
    # reuses the already-written, already-checked settings.ini (see get_server.py)
    sys.path.insert(0, str(HERE))
    from get_server import load_settings  # noqa: E402  (imported late on purpose)
    settings = load_settings()
    pub = str(settings["ssh_public_key"])
    key = pub[:-4] if pub.endswith(".pub") else pub
    path = pathlib.Path(key).expanduser()
    if not path.exists():
        fail(f"SSH private key not found: {path}\n"
             f"(settings.ini says the public key is {pub})")
    return path


def run(cmd, **kw):
    print("$ " + " ".join(cmd))
    return subprocess.run(cmd, check=True, **kw)


def ssh_cmd(ip, key):
    return ["ssh", "-i", str(key), "-o", "StrictHostKeyChecking=accept-new",
            f"ubuntu@{ip}"]


def open_ports():
    """Adds ingress rules for TCP 80 and 443 to the network's security list (once;
    safe to run again — it skips a rule that is already there)."""
    sys.path.insert(0, str(HERE))
    from get_server import load_everything, find_subnet, call, need, Stop, Offline

    try:
        settings, cfg = load_everything()
        network, subnet = find_subnet(cfg, settings["network"])
    except Stop as error:
        fail(str(error))
    except Offline as error:
        fail(f"Could not reach Oracle ({error}). Is the internet on?")

    list_id = subnet.get("securityListIds", [None])[0]
    if not list_id:
        fail("This subnet has no security list Oracle will let a script edit. "
             "Open the ports by hand instead: Console -> Networking -> Virtual "
             "Cloud Networks -> your network -> Security Lists -> the subnet's "
             "list -> Add Ingress Rules -> 0.0.0.0/0, TCP, destination port 80 "
             "(and again for 443).")
    status, sec_list = call(cfg, "GET", "iaas", f"/securityLists/{list_id}")
    sec_list = need(status, sec_list, "reading the security list")
    rules = sec_list.get("ingressSecurityRules", [])
    have = {r["tcpOptions"]["destinationPortRange"]["min"]
            for r in rules if r.get("protocol") == "6" and r.get("tcpOptions")
            and r["tcpOptions"].get("destinationPortRange")}
    added = []
    for port in (80, 443):
        if port in have:
            continue
        rules.append({
            "protocol": "6", "source": "0.0.0.0/0", "isStateless": False,
            "tcpOptions": {"destinationPortRange": {"min": port, "max": port}},
        })
        added.append(port)
    if not added:
        print("Ports 80 and 443 are already open in the security list.")
        return
    status, answer = call(cfg, "PUT", "iaas", f"/securityLists/{list_id}",
                          body={"ingressSecurityRules": rules})
    need(status, answer, "opening the ports")
    print(f"Opened {', '.join(str(p) for p in added)} in the security list.")
    print("The server's own firewall is opened automatically the first time you deploy.")


def deploy():
    ip = read_ip()
    key = ssh_key_path()
    print(f"Server: {ip}\n")

    # 1) copy the code (built fresh on the server, so it matches its own CPU — the
    #    free server is ARM64, which can differ subtly from the machine you type on)
    exclude_args = []
    for pattern in RSYNC_EXCLUDES:
        exclude_args += ["--exclude", pattern]
    run(["rsync", "-az", "--delete", "-e", f"ssh -i {key} -o StrictHostKeyChecking=accept-new",
         *exclude_args, f"{REPO}/", f"ubuntu@{ip}:{REMOTE_DIR}/"])

    # 2) the secrets: sent on their own, straight into the server's copy of the
    #    project (never written into this script, never put through rsync's
    #    excludes-by-name matching, so a typo there could never leak it)
    if not ENV_FILE.exists():
        fail(f"{ENV_FILE} does not exist. Copy the one from Render (or wherever "
             "the site runs today) to the repository's root as .env, then run this again.")
    run(["scp", "-i", str(key), "-o", "StrictHostKeyChecking=accept-new",
         str(ENV_FILE), f"ubuntu@{ip}:{REMOTE_DIR}/.env"])

    # 3) Docker (install once if missing), build, and (re)start the container.
    #    The server's own firewall (iptables) only lets SSH through by default
    #    (see the guide); this adds the one rule the website needs, every time,
    #    which costs nothing when it is already there.
    remote_script = f"""
set -e
if ! command -v docker >/dev/null 2>&1; then
  echo "Installing Docker..."
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker ubuntu
fi
sudo mkdir -p {REMOTE_DIR}/server/uploads
cd {REMOTE_DIR}
sudo docker build -t {IMAGE_NAME} .
sudo docker rm -f {CONTAINER_NAME} 2>/dev/null || true
sudo docker run -d --name {CONTAINER_NAME} --restart unless-stopped \\
  --env-file .env -e PORT={APP_PORT} \\
  -p 80:{APP_PORT} \\
  -v {REMOTE_DIR}/server/uploads:/app/server/uploads \\
  {IMAGE_NAME}
sudo iptables -C INPUT -p tcp --dport 80 -j ACCEPT 2>/dev/null \\
  || sudo iptables -I INPUT -p tcp --dport 80 -j ACCEPT
sudo netfilter-persistent save 2>/dev/null || true
echo "Running:"
sudo docker ps --filter name={CONTAINER_NAME}
"""
    run(ssh_cmd(ip, key) + [remote_script])
    print(f"\nDone. Open: http://{ip}")
    print("(No HTTPS yet — that needs a domain name pointed at this address, "
          "then a certificate. Ask for that step once you have one.)")


def logs():
    ip, key = read_ip(), ssh_key_path()
    run(ssh_cmd(ip, key) + [f"sudo docker logs -f --tail 100 {CONTAINER_NAME}"])


def shell():
    ip, key = read_ip(), ssh_key_path()
    subprocess.run(ssh_cmd(ip, key))


def main(argv):
    cmd = argv[1] if len(argv) > 1 else "deploy"
    try:
        if cmd in ("deploy", "up"):
            deploy()
        elif cmd in ("open-ports", "ports"):
            open_ports()
        elif cmd == "logs":
            logs()
        elif cmd == "shell":
            shell()
        else:
            print(__doc__)
            return 1
    except subprocess.CalledProcessError as error:
        fail(f"\n{error.cmd[0]} failed (exit {error.returncode}). See the output above.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
