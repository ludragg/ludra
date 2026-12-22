package voice

import (
	"context"
	"net"
	"runtime"
	"syscall"
)

const soReusePort = 0xf

func listen(address string) ([]net.PacketConn, error) {
	count := min(max(runtime.NumCPU(), 1), 4)
	config := net.ListenConfig{
		Control: func(_, _ string, raw syscall.RawConn) error {
			var failed error
			err := raw.Control(func(fd uintptr) {
				failed = syscall.SetsockoptInt(int(fd), syscall.SOL_SOCKET, soReusePort, 1)
			})
			if err != nil {
				return err
			}
			return failed
		},
	}
	listeners := make([]net.PacketConn, 0, count)
	for range count {
		listener, err := config.ListenPacket(context.Background(), "udp4", address)
		if err != nil {
			for _, open := range listeners {
				open.Close()
			}
			return nil, err
		}
		tune(listener)
		listeners = append(listeners, listener)
	}
	return listeners, nil
}
