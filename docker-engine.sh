# On a Mac with a dedicated Birla Lima VM, keep Docker Desktop settings separate.
if [ -z "${DOCKER_HOST:-}${DOCKER_CONTEXT:-}" ] && [ -f "$HOME/.lima/birla/lima.yaml" ] && [ -f "$HOME/.config/birla-docker/config.json" ]; then
    export DOCKER_CONFIG="$HOME/.config/birla-docker"
    export DOCKER_HOST="unix://$HOME/.lima/birla/sock/docker.sock"
    if [ ! -S "$HOME/.lima/birla/sock/docker.sock" ]; then
        limactl start -y birla
    fi
    remaining=60
    until docker info >/dev/null 2>&1; do
        if [ "$remaining" -eq 0 ]; then
            echo "Docker did not start in the Birla VM." >&2
            exit 1
        fi
        remaining=$((remaining - 1))
        sleep 1
    done
fi
